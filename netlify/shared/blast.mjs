/**
 * Text blasts from the shop's own phone.
 *
 * The website never sends a text. It works out who should get one and hands
 * the shop iPhone a small batch at a time; a shortcut on that phone sends each
 * one from Sandy's number through Messages, one client at a time.
 *
 * Everything here is plain data in, plain data out, so it can be tested
 * without Square or the blob store.
 */

/** The blast being sent now. Only one at a time. Change the id for a new blast. */
export const BLAST = {
  id: 'holiday-2026-12',
  template: "Hi {name}, it's Sandy. The holidays are here, and December always gets busy in my chair with parties, family photos and time off work. If you'd like to look your best for the season, I'd book early so you get the day and time that suits you. Wishing you and your family a warm and happy holiday season! Reply STOP and I won't text again.",
  // Clients with an appointment from now through this moment are left out.
  bookedUntil: '2027-01-01T05:00:00Z',      // midnight Dec 31, shop time
  // After this moment the blast hands out nothing, ever. The daily runs on the
  // phone then find nothing to send until a new blast (new id) is set up.
  sendUntil: '2026-12-15T05:00:00Z',        // end of Dec 14, shop time
  // Who is left out by hand (the owner's own record, records whose first name
  // isn't the client's, clients already texted) is kept in the private blob
  // store, never in this public code: see skips in ../functions/blast.mjs.
};

/** Square stores phones as +1XXXXXXXXXX. Anything else is not a US mobile we can text. */
export function usPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return null;
}

/** "jayden" -> "Jayden", "JOE" -> "Joe", "Dan " -> "Dan". Null if there is no usable first name. */
export function firstName(given) {
  const w = String(given || '').trim().split(/\s+/)[0] || '';
  if (!w || w.endsWith('.') || !/^[A-Za-z][A-Za-z'-]*$/.test(w)) return null;
  const mixed = w !== w.toLowerCase() && w !== w.toUpperCase();
  return mixed ? w : w[0].toUpperCase() + w.slice(1).toLowerCase();
}

const LIVE_BOOKING = new Set(['PENDING', 'ACCEPTED']);

/**
 * Who gets this blast, in a steady order (by first name), one entry per phone.
 *   customers: Square customer records
 *   bookings:  Square bookings that start between now and blast.bookedUntil
 */
export function recipients({ customers = [], bookings = [], blast = BLAST, skips = {} }) {
  const skipIds = new Set(skips.ids || []);
  const skipPhones = new Set((skips.phones || []).map(usPhone).filter(Boolean));

  const byId = new Map(customers.map(c => [c.id, c]));
  const bookedIds = new Set(bookings.filter(b => LIVE_BOOKING.has(b.status)).map(b => b.customer_id).filter(Boolean));
  // Someone booked under one record may have another record with the same number.
  const bookedPhones = new Set([...bookedIds].map(id => usPhone(byId.get(id)?.phone_number)).filter(Boolean));

  const chosen = new Map();     // phone -> entry
  for (const c of customers) {
    if (skipIds.has(c.id) || bookedIds.has(c.id)) continue;
    const phone = usPhone(c.phone_number);
    if (!phone || skipPhones.has(phone) || bookedPhones.has(phone)) continue;
    const name = firstName(c.given_name);
    if (!name) continue;
    const entry = { id: c.id, phone, name, full: !!(c.family_name || '').trim() };
    const had = chosen.get(phone);
    // Two records, one number: keep the fuller record (the one with a last name).
    if (!had || (!had.full && entry.full)) chosen.set(phone, entry);
  }
  return [...chosen.values()]
    .sort((a, b) => a.name.localeCompare(b.name) || a.phone.localeCompare(b.phone))
    .map(({ id, phone, name }) => ({ id, phone, name, text: blast.template.replace('{name}', name) }));
}

/**
 * The list is locked the first time a batch goes out, so nobody can join this
 * blast later: not a client whose appointment has since passed, not a client
 * added to Square afterwards. Each run sends only to people on the locked list
 * who are still eligible now (someone who books in the meantime still drops off).
 */
export async function lockedList({ list, store, blastId = BLAST.id, lock = false }) {
  const key = `${blastId}/list`;
  let locked = await store.get(key, { type: 'json' });
  if (!locked && lock) {
    await store.setJSON(key, list.map(r => r.phone), { onlyIfNew: true });
    locked = await store.get(key, { type: 'json' });
  }
  if (!locked) return list;
  const allowed = new Set(locked);
  return list.filter(r => allowed.has(r.phone));
}

/** Texts only go out in the daytime, shop time: 9 AM to 8 PM. */
export function sendingHours(now = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(now));
  const h = Number(parts.find(p => p.type === 'hour').value);
  return h >= 9 && h < 20;
}

/**
 * Hand out the next batch. Each phone is claimed in the store before it is
 * handed out, so a number is given out once at most, even if the shortcut is
 * run twice at the same moment. If the phone fails partway through a batch,
 * the rest of that batch is skipped rather than sent twice.
 */
export async function nextBatch({ list, store, blastId = BLAST.id, size = 40, now = Date.now() }) {
  const prefix = `${blastId}/sent/`;
  const sent = new Set((await store.list({ prefix })).blobs.map(b => '+' + b.key.slice(prefix.length)));
  const out = [];
  for (const r of list) {
    if (out.length >= size) break;
    if (sent.has(r.phone)) continue;
    const { modified } = await store.setJSON(prefix + r.phone.slice(1), { at: new Date(now).toISOString(), id: r.id }, { onlyIfNew: true });
    if (modified) { out.push({ phone: r.phone, text: r.text, name: r.name }); sent.add(r.phone); }
  }
  const remaining = list.filter(r => !sent.has(r.phone)).length;
  return { messages: out, remaining };
}

/** What has gone out so far, for checking on a blast without sending anything. */
export async function progress({ list, store, blastId = BLAST.id }) {
  const prefix = `${blastId}/sent/`;
  const sent = new Set((await store.list({ prefix })).blobs.map(b => '+' + b.key.slice(prefix.length)));
  return { total: list.length, sent: list.filter(r => sent.has(r.phone)).length, remaining: list.filter(r => !sent.has(r.phone)).length };
}
