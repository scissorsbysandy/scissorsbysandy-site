/**
 * Text blasts, sent by the shop iPhone from Sandy's own number.
 *
 *   GET /api/blast?key=...            -> { messages: [{ phone, text, name }], remaining }
 *        The next batch (up to 40). Each number is marked as sent the moment it is
 *        handed out, so running the shortcut again never repeats anyone.
 *        Outside 9 AM to 8 PM shop time it hands out nothing.
 *        Add &format=list for just the array [{ phone, text }], so the iPhone
 *        shortcut can loop over it directly (4 steps instead of 7).
 *        Add &confirm=1 when the shortcut confirms each text: then a text only counts
 *        as sent once the phone says so, and a batch cut off by a dropped connection
 *        is picked up again later instead of being lost (see ../shared/blast.mjs).
 *   GET /api/blast?key=...&done=+1732...  -> { ok }   the phone: this text went out.
 *   POST /api/blast?key=...  {resolve: {phone, went: true|false}}   a held text was checked.
 *   GET /api/blast?key=...&check=1    -> { total, sent, remaining, list: [{ name, last4 }] }
 *        Who is on the list and how far along it is. Sends nothing.
 *   POST /api/blast?key=...  {skips: {ids: [...], phones: [...]}}  -> { ok, skips }
 *        Sets who is left out by hand. Kept in the private store, never in this code.
 *   GET .../api/blast?key=...&export=1 gives the same people with their email, for an email blast later. Emails are
 *        kept in Square's private notify_email field (or the email field), so this
 *        reads one record at a time and is slower. Sends nothing.
 *
 * Locked with a key that only the shop iPhone's shortcut holds. The code keeps a
 * one-way fingerprint (SHA-256) of it, never the key itself. Who gets the blast is worked out fresh from Square on
 * every call (see ../shared/blast.mjs), so a client who books in the meantime
 * drops off the list on their own. On a preview the store is separate and no
 * batch is handed out, so a preview can never text a client.
 */
import { getStore } from '@netlify/blobs';
import { square, setup } from './square.mjs';
import { BLAST, recipients, nextBatch, progress, sendingHours, lockedList, confirmSent, resolveUnsure, usPhone } from '../shared/blast.mjs';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const KEY_SHA256 = '85e8f706953fea85df3395e9e4057491bda21c8ad31ddee7bfc03aa903e7466c';

async function keyOk(given) {
  if (!given) return false;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(given));
  const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  let d = hex.length ^ KEY_SHA256.length;
  for (let i = 0; i < Math.min(hex.length, KEY_SHA256.length); i++) d |= hex.charCodeAt(i) ^ KEY_SHA256.charCodeAt(i);
  return d === 0;
}

async function allCustomers() {
  const out = [];
  let cursor;
  do {
    const q = new URLSearchParams({ limit: '100' });
    if (cursor) q.set('cursor', cursor);
    const r = await square(`/v2/customers?${q}`);
    out.push(...(r.customers || []));
    cursor = r.cursor;
  } while (cursor);
  return out;
}

/** A client's email: Square's own field, else the private notify_email field the booking emails use. */
async function withEmails(list, customers) {
  const byId = new Map(customers.map(c => [c.id, c]));
  const { custom_attribute_definitions: defs = [] } = await square('/v2/customers/custom-attribute-definitions?limit=100');
  const key = (defs.find(d => d.key === 'notify_email' || String(d.key).endsWith(':notify_email')) || {}).key;
  const out = new Array(list.length);
  let i = 0;
  async function worker() {
    while (i < list.length) {
      const n = i++; const r = list[n];
      let email = String(byId.get(r.id)?.email_address || '').trim();
      if (!email && key) {
        try {
          const { custom_attribute } = await square(`/v2/customers/${encodeURIComponent(r.id)}/custom-attributes/${encodeURIComponent(key)}`);
          email = String(custom_attribute?.value || '').trim();
        } catch { /* no email on file */ }
      }
      out[n] = { name: r.name, phone: r.phone, email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email.toLowerCase() : '' };
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

async function upcomingBookings(now) {
  const { locationId } = await setup();
  const out = [];
  let cursor;
  do {
    const q = new URLSearchParams({ location_id: locationId, start_at_min: new Date(now).toISOString(), start_at_max: BLAST.bookedUntil, limit: '100' });
    if (cursor) q.set('cursor', cursor);
    const r = await square(`/v2/bookings?${q}`);
    out.push(...(r.bookings || []));
    cursor = r.cursor;
  } while (cursor);
  return out;
}

export default async (request, context) => {
  const url = new URL(request.url);
  if (!(await keyOk(url.searchParams.get('key') || ''))) return json(404, { error: 'Not found' });

  const live = context?.deploy?.context === 'production';
  const store = globalThis.__SBS_TEST_BLAST_STORE__ || getStore({ name: live ? 'blasts' : 'blasts-preview', consistency: 'strong' });
  const now = Date.now();
  const asList = url.searchParams.get('format') === 'list';
  const reply = (status, body) => asList && !url.searchParams.get('check') && !url.searchParams.get('export') && request.method === 'GET'
    ? json(status, (body.messages || []).map(m => ({ phone: m.phone, text: m.text })))
    : json(status, body);

  const done = url.searchParams.get('done');
  if (done && request.method === 'GET') {
    const phone = usPhone(done);
    if (!phone) return json(400, { error: 'Bad phone' });
    return json(200, await confirmSent({ phone, store }));
  }

  if (request.method === 'POST') {
    let body; try { body = await request.json(); } catch { return json(400, { error: 'Bad request' }); }
    if (body?.resolve) {
      const phone = usPhone(body.resolve.phone);
      if (!phone) return json(400, { error: 'Bad phone' });
      return json(200, await resolveUnsure({ phone, went: !!body.resolve.went, store }));
    }
    if (body?.lock) {
      // Lock the list right now (otherwise it locks on the first batch handed out).
      const [customers, bookings, saved] = await Promise.all([allCustomers(), upcomingBookings(now), store.get('config/skips', { type: 'json' })]);
      if (!saved) return json(409, { error: 'Skip list not set yet.' });
      const list = await lockedList({ list: recipients({ customers, bookings, skips: saved }), store, lock: true });
      return json(200, { ok: true, locked: list.length });
    }
    const s = body?.skips || {};
    const skips = { ids: (s.ids || []).map(String).filter(x => /^[A-Za-z0-9_-]{6,64}$/.test(x)), phones: (s.phones || []).map(String).filter(x => /^\+1\d{10}$/.test(x)) };
    await store.setJSON('config/skips', skips);
    return json(200, { ok: true, skips: { ids: skips.ids.length, phones: skips.phones.length } });
  }
  if (request.method !== 'GET') return json(405, { error: 'Method not allowed' });

  try {
    const [customers, bookings, saved] = await Promise.all([allCustomers(), upcomingBookings(now), store.get('config/skips', { type: 'json' })]);
    // No skip list saved yet: hand out nothing rather than text people who should be left out.
    if (!saved) return reply(200, { messages: [], remaining: 0, note: 'Skip list not set yet.' });
    const open = Date.now() < Date.parse(BLAST.sendUntil);
    const fresh = recipients({ customers, bookings, skips: saved });
    // Locked the first time a batch is handed out on the live site.
    const handingOut = live && open && sendingHours(now) && !url.searchParams.get('check') && !url.searchParams.get('export');
    const list = await lockedList({ list: fresh, store, lock: handingOut });

    if (url.searchParams.get('export')) {
      const rows = await withEmails(list, customers);
      return json(200, { blast: BLAST.id, total: rows.length, withEmail: rows.filter(r => r.email).length, list: rows });
    }
    if (url.searchParams.get('check')) {
      const p = await progress({ list, store, now });
      return json(200, { blast: BLAST.id, ...p, list: list.map(r => ({ name: r.name, last4: r.phone.slice(-4) })) });
    }
    if (!live) return reply(200, { messages: [], remaining: list.length, note: 'Preview: nothing is handed out here.' });
    if (!open) return reply(200, { messages: [], remaining: 0, note: 'This blast has ended.' });
    if (!sendingHours(now)) return reply(200, { messages: [], remaining: (await progress({ list, store, now })).remaining, note: 'Texts only go out from 9 AM to 8 PM.' });

    const size = Math.min(50, Math.max(1, Number(url.searchParams.get('size')) || 40));
    const batch = await nextBatch({ list, store, size, now, confirm: url.searchParams.get('confirm') === '1' });
    console.log(`blast ${BLAST.id}: handed out ${batch.messages.length}, ${batch.remaining} left`);
    return reply(200, batch);
  } catch (err) {
    console.error('blast failed:', err.message);
    return reply(502, { error: 'Could not build the list right now', messages: [] });
  }
};

export const config = { path: '/api/blast' };
