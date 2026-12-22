/**
 * Using a gift certificate when booking online.
 *
 * The client types the certificate number at the end of booking. The service
 * it covers shows $0, the booking carries a line in Sandy's note saying not to
 * charge for it, and the certificate is held for that booking so it can't be
 * booked twice. If the booking is cancelled (online, or by Sandy in Square) the
 * certificate is free again: a hold is only honoured while its booking is live.
 *
 * Two kinds of certificate:
 *   SBS-W001 ...  bought on the website. Everything is on record: the service,
 *                 that it was paid, and the date it runs out.
 *   SBS-001 ...   printed ones from the shop. The numbers are known. One
 *                 rung up in Square as a Gift Certificate with its number in
 *                 the note is on record (printed/SBS-023, see shopsales.mjs);
 *                 otherwise the booking note asks Sandy to check the number
 *                 against her own records. SBS-001 is The
 *                 Executive, SBS-002 to SBS-021 The Majesty, and SBS-022 to
 *                 SBS-046 have the service written in by hand, so the client
 *                 says which of their services it is for. One of those with a
 *                 dollar amount written in instead (on record with `value`,
 *                 see shopsales.mjs) is a balance: each visit uses what it
 *                 can of what is left ($50 today, $50 next time), and the
 *                 client pays the rest of a visit that costs more.
 *                 One bought for a dollar amount (15 Dec 2026, `value` on the
 *                 purchase) is a balance, the same as a printed dollar one.
 *   SBS-TEST-001  preview purchases only (they live in the preview store).
 *
 * Records, in the same store as the purchases:
 *   serial/SBS-W001   -> { ref }   written when the certificate is numbered
 *   redeemed/SBS-W001 -> { bookingId, idem, serviceId, at }   the hold
 *   redeemed/SBS-022  -> { uses: { <bookingId | pending:idem>: { amount, at } } }
 *   chair/SBS-022     -> { uses: { <orderId>: { amount, day, at, replaces? } } }
 *                        used at checkout in Square (shopsales.mjs, 15 Dec 2026)
 *                        a dollar certificate: what each visit takes from it. A
 *                        visit that is cancelled (or a no-show) gives its share back.
 */
import { isRef } from './gift.mjs';

const MAJESTY = 'HI56BUDBSE5WKJFY33OUZBVJ';
const EXECUTIVE = 'G4JZOME4BD7FALXANU2OTDGK';
/** Printed at the shop. Anything outside these isn't a certificate Sandy issued. */
export const PRINTED = (n) =>
  n === 1 ? { serviceId: EXECUTIVE }
  : n >= 2 && n <= 21 ? { serviceId: MAJESTY }
  : n >= 22 && n <= 46 ? { serviceId: null }
  : null;

/** "sbs w1", "SBS-W001", "w001" -> "SBS-W001"; "sbs 12", "12" -> "SBS-012"; "test 2" -> "SBS-TEST-002". */
export function normalizeSerial(raw) {
  const t = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pad = (d) => String(Number(d)).padStart(3, '0');
  let m = t.match(/^(?:SBS)?W(\d{1,4})$/);
  if (m && Number(m[1]) > 0) return 'SBS-W' + pad(m[1]);
  m = t.match(/^(?:SBS)?TEST(\d{1,4})$/);
  if (m && Number(m[1]) > 0) return 'SBS-TEST-' + pad(m[1]);
  m = t.match(/^(?:SBS)?(\d{1,3})$/);
  if (m && Number(m[1]) > 0) return 'SBS-' + pad(m[1]);
  return '';
}

/**
 * Dollar certificates used at the chair before checkouts were read (or rung up
 * without the Gift Certificate discount), entered by hand:
 * { 'SBS-022': [{ amount: 50, at: '2026-12-20' }] }. Numbers only, no names.
 */
export const SHOP_USES = {};

/** Checkouts where Sandy used this certificate (the Gift Certificate discount with its number). */
async function chairUses(serial, store) {
  return Object.values((await store.get('chair/' + serial, { type: 'json' }))?.uses || {});
}

/** What is left on a dollar certificate, leaving out the asker's own visit. */
async function balanceOf(serial, value, { store, bookingId = '', idem = '', bookingLive, now }) {
  let left = Number(value) - (SHOP_USES[serial] || []).reduce((a, u) => a + Number(u.amount || 0), 0);
  // What Sandy took off at checkouts (shopsales.mjs). A checkout for a visit booked
  // online with the certificate stands in for that booking's share.
  const chair = await chairUses(serial, store);
  const settled = new Set(chair.map((u) => u.replaces).filter(Boolean));
  for (const u of chair) left -= Number(u.amount || 0);
  const uses = (await store.get('redeemed/' + serial, { type: 'json' }))?.uses || {};
  for (const [key, u] of Object.entries(uses)) {
    if (settled.has(key)) continue;
    if (await useCounts(key, u, { bookingId, idem, bookingLive, now })) left -= Number(u.amount || 0);
  }
  return Math.max(0, Math.round(left * 100) / 100);
}
async function useCounts(key, u, { bookingId = '', idem = '', bookingLive, now }) {
  if (bookingId && key === bookingId) return false;
  if (idem && key === 'pending:' + idem) return false;
  if (key.startsWith('pending:')) return now().getTime() - Date.parse(u.at || 0) < PENDING_MS;
  return bookingLive ? !!(await bookingLive(key)) : true;
}

const shopToday = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "December 2, 2028" -> "2028-12-02" */
function isoDay(text) {
  const m = String(text || '').match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  const mo = m ? MONTHS.indexOf(m[1]) : -1;
  return mo < 0 ? '' : `${m[3]}-${String(mo + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

// A hold taken while a booking is being made, before Square has given it an id.
// If that request dies half way, the hold lapses on its own.
const PENDING = 'pending';
const PENDING_MS = 10 * 60 * 1000;

/**
 * Is this hold someone else's? The asker is a booking, or a booking request
 * by its idempotency key. `bookingLive(id)` says whether a booking still stands.
 */
async function heldElsewhere(hold, { bookingId = '', idem = '', bookingLive, now }) {
  if (!hold) return false;
  if (bookingId && hold.bookingId === bookingId) return false;
  if (idem && hold.idem === idem) return false;
  if (hold.bookingId === PENDING) return now().getTime() - Date.parse(hold.at || 0) < PENDING_MS;
  return bookingLive ? !!(await bookingLive(hold.bookingId)) : true;
}

/**
 * Certificates numbered before the serial/ index existed (2 Dec 2026) are found
 * by looking through the purchases, and indexed so the next lookup is direct.
 */
async function findBySerial(store, serial) {
  const { blobs = [] } = (await store.list()) || {};
  for (const { key } of blobs) {
    if (!isRef(key)) continue;
    const r = await store.get(key, { type: 'json' });
    if (r && r.serial === serial) {
      try { await store.setJSON('serial/' + serial, { ref: key }); } catch { /* the lookup still works */ }
      return r;
    }
  }
  return null;
}

/**
 * What a number is, and whether it can be used now.
 * -> { serial, kind: 'online'|'printed', serviceId (null: the client says), serviceName, status }
 *    status: 'valid' | 'used' | 'expired' | 'unknown'
 */
export async function lookupCertificate(raw, { store, bookingId = '', idem = '', bookingLive, now = () => new Date() } = {}) {
  const serial = normalizeSerial(raw);
  if (!serial) return { serial: '', status: 'unknown' };
  const hold = await store.get('redeemed/' + serial, { type: 'json' });
  const busy = () => heldElsewhere(hold, { bookingId, idem, bookingLive, now });

  if (serial.startsWith('SBS-W') || serial.startsWith('SBS-TEST-')) {
    const ix = await store.get('serial/' + serial, { type: 'json' });
    let r = isRef(ix?.ref) ? await store.get(ix.ref, { type: 'json' }) : null;
    if (!r) r = await findBySerial(store, serial);
    if (!r || r.serial !== serial || !['paid', 'sent'].includes(r.status)) return { serial, status: 'unknown' };
    const base = { serial, kind: 'online', serviceId: r.serviceId, serviceName: r.serviceName, to: r.to, validThrough: r.validThrough };
    const until = isoDay(r.validThrough);
    if (until && until < shopToday(now())) return { ...base, status: 'expired' };
    if (Number(r.value) > 0) {
      const balance = await balanceOf(serial, r.value, { store, bookingId, idem, bookingLive, now });
      return { ...base, serviceId: null, serviceName: '', value: Number(r.value), balance, status: balance > 0 ? 'valid' : 'spent' };
    }
    return { ...base, status: (await busy()) || (await chairUses(serial, store)).length ? 'used' : 'valid' };
  }

  const p = PRINTED(Number(serial.slice(4)));
  if (!p) return { serial, status: 'unknown' };
  const base = { serial, kind: 'printed', serviceId: p.serviceId,
    serviceName: p.serviceId === MAJESTY ? 'The Majesty Hot Towel Straight-Razor Shave' : p.serviceId === EXECUTIVE ? 'The Executive' : '' };
  // Sold at the shop and rung up as a Gift Certificate in Square (shopsales.mjs):
  // the service and the sale are on record, so Sandy has nothing to check.
  const sold = await store.get('printed/' + serial, { type: 'json' });
  if (!p.serviceId && Number(sold?.value) > 0) {
    const balance = await balanceOf(serial, sold.value, { store, bookingId, idem, bookingLive, now });
    return { ...base, recorded: true, serviceId: null, serviceName: '', value: Number(sold.value), balance,
      status: balance > 0 ? 'valid' : 'spent' };
  } else if (sold?.serviceId) {
    Object.assign(base, { recorded: true, serviceId: p.serviceId || sold.serviceId,
      serviceName: p.serviceId ? base.serviceName : (sold.serviceName || ''), ...(sold.to ? { to: sold.to } : {}) });
  }
  return { ...base, status: (await busy()) || (await chairUses(serial, store)).length ? 'used' : 'valid' };
}

const bad = (msg, extra = {}) => Object.assign(new Error(msg), { status: 400 }, extra);
export const MSG = {
  unknown: "I can't find that certificate number. Please check it, or call or text me at (848) 230-5995",
  used: 'That certificate has already been used, or is booked for another visit. Please call or text me at (848) 230-5995',
  expired: 'That certificate has expired. Please call or text me at (848) 230-5995 and I’ll sort it out',
  spent: 'That certificate has been used up, or what’s left is booked for another visit. Please call or text me at (848) 230-5995',
  otherClient: 'That certificate is saved to another client. Please call or text me at (848) 230-5995',
};

/**
 * Which of the visit's services the certificate pays for.
 * `chosen` is the service the client picked, for a certificate that doesn't say.
 * -> { cert, serviceId }, or throws a 400 the client can act on:
 *    err.needs  = the service it is for, when that isn't in the visit
 *    err.choose = the visit's services, when the client has to say which
 */
export async function matchCertificate(raw, services, opts = {}) {
  const cert = await lookupCertificate(raw, opts);
  if (cert.status !== 'valid') throw bad(MSG[cert.status] || MSG.unknown, { cert });
  const ids = (services || []).map(String);
  if (cert.value) return { cert, serviceId: null, value: cert.balance };
  if (cert.serviceId) {
    if (!ids.includes(cert.serviceId)) {
      throw bad(`That certificate is for ${cert.serviceName}. Add it to your visit to use the certificate`, { needs: cert.serviceId, cert });
    }
    return { cert, serviceId: cert.serviceId };
  }
  const chosen = String(opts.chosen || '');
  if (chosen && ids.includes(chosen)) return { cert, serviceId: chosen };
  throw bad('Which service is the certificate for?', { choose: ids, cert });
}

/* ------------------------------------------------------------------------
 * Certificates saved to a client (15 Dec 2026).
 *
 * The first visit that uses a certificate, booked online or checked out at the
 * chair, saves it to that client's Square profile. After that the booking page
 * offers it to them (once their phone and email both match the profile), and
 * Sandy can check it out without typing the number. Someone else can't book
 * with it online. Using it is always the client's choice.
 *   owner/SBS-022       -> { customerId, at, via }
 *   client/<customerId> -> { serials: ['SBS-022', ...] }   oldest first
 * ---------------------------------------------------------------------- */
export async function ownerOf(serial, store) {
  return (await store.get('owner/' + serial, { type: 'json' }))?.customerId || '';
}
export async function clientCertificates(customerId, store) {
  return customerId ? (await store.get('client/' + customerId, { type: 'json' }))?.serials || [] : [];
}
/** Save the certificate to this client, unless it is already someone's. -> the owner */
export async function linkCertificate(serial, customerId, { store, now = () => new Date(), via = '' } = {}) {
  if (!serial || !customerId) return '';
  const res = await store.setJSON('owner/' + serial, { customerId, at: now().toISOString(), via }, { onlyIfNew: true });
  const owner = res && res.modified === false ? await ownerOf(serial, store) : customerId;
  if (owner === customerId) await addToClient(serial, customerId, store);
  return owner;
}
/** List the certificate on this client's profile too (it stays its owner's). */
export async function addToClient(serial, customerId, store) {
  const key = 'client/' + customerId;
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(key, { type: 'json' });
    const serials = cur?.data?.serials || [];
    if (serials.includes(serial)) return;
    const next = { serials: [...serials, serial] };
    const r = cur ? await store.setJSON(key, next, { onlyIfMatch: cur.etag }) : await store.setJSON(key, next, { onlyIfNew: true });
    if (!r || r.modified !== false) return;
  }
  throw new Error('could not save certificate ' + serial + ' to the client');
}
/**
 * May this client book with the certificate online? Yes if it is theirs or no
 * one's yet. If it is saved to another Square record, yes only when that record
 * is plainly the same person (the same phone number, or the same email): one
 * client can end up with two records, say a phone-only record from the shop and
 * a newer one from booking with another number. -> 'own' | 'shared', or throws.
 */
export async function assertMayUse(serial, customerId, store, samePerson) {
  const owner = await ownerOf(serial, store);
  if (!owner || !customerId || owner === customerId) return 'own';
  if (samePerson && await samePerson(owner)) return 'shared';
  throw bad(MSG.otherClient);
}

/** Hold the certificate for a booking about to be made. Fails if another booking holds it. */
export async function reserve(serial, { store, serviceId, idem = '', bookingLive, now = () => new Date(), amount, value }) {
  const key = 'redeemed/' + serial;
  if (amount) {
    // A dollar certificate: take this visit's share, if that much is still left.
    for (let i = 0; i < 5; i++) {
      const cur = await store.getWithMetadata(key, { type: 'json' });
      const left = await balanceOf(serial, value, { store, idem, bookingLive, now });
      if (left + 0.001 < amount) throw bad(MSG.spent);
      const uses = { ...(cur?.data?.uses || {}), ['pending:' + idem]: { amount, at: now().toISOString() } };
      const res = cur
        ? await store.setJSON(key, { uses }, { onlyIfMatch: cur.etag })
        : await store.setJSON(key, { uses }, { onlyIfNew: true });
      if (!res || res.modified !== false) return;
    }
    throw bad(MSG.spent);
  }
  const hold = { bookingId: PENDING, idem, serviceId, at: now().toISOString() };
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(key, { type: 'json' });
    if (cur?.data && await heldElsewhere(cur.data, { idem, bookingLive, now })) throw bad(MSG.used);
    const res = cur
      ? await store.setJSON(key, hold, { onlyIfMatch: cur.etag })
      : await store.setJSON(key, hold, { onlyIfNew: true });
    if (!res || res.modified !== false) return;
  }
  throw bad(MSG.used);
}
/** Square has made the booking: the hold is now that booking's. */
export async function attach(serial, bookingId, { store, serviceId, idem = '', now = () => new Date(), amount }) {
  if (amount) return moveUse(serial, { store, from: 'pending:' + idem, to: bookingId, use: { amount, at: now().toISOString() } });
  await store.setJSON('redeemed/' + serial, { bookingId, idem, serviceId, at: now().toISOString() });
}
/** Free it again, but only if this booking (or this booking request) is the one holding it. */
export async function release(serial, { store, bookingId = '', idem = '' }) {
  const cur = await store.get('redeemed/' + serial, { type: 'json' });
  if (!cur) return false;
  if (cur.uses) {
    const k = bookingId && cur.uses[bookingId] ? bookingId : idem && cur.uses['pending:' + idem] ? 'pending:' + idem : '';
    return k ? moveUse(serial, { store, from: k }) : false;
  }
  if ((bookingId && cur.bookingId === bookingId) || (idem && cur.idem === idem && cur.bookingId === PENDING)) {
    await store.delete('redeemed/' + serial);
    return true;
  }
  return false;
}

/** Change one visit's share of a dollar certificate (rename or drop it), safely against other writers. */
async function moveUse(serial, { store, from, to = '', use }) {
  const key = 'redeemed/' + serial;
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(key, { type: 'json' });
    const uses = { ...(cur?.data?.uses || {}) };
    delete uses[from];
    if (to) uses[to] = use;
    const res = cur ? await store.setJSON(key, { uses }, { onlyIfMatch: cur.etag }) : await store.setJSON(key, { uses }, { onlyIfNew: true });
    if (!res || res.modified !== false) return true;
  }
  throw new Error('could not update certificate ' + serial);
}

/* The line in Sandy's booking note. The emails, the checkout and the page read it back. */
export const GIFT_MARK = 'GIFT CERTIFICATE';
const usd = (n) => '$' + (Math.round(Number(n) * 100) / 100).toFixed(2).replace(/\.00$/, '');
/** What a dollar-value certificate pays of a visit costing `total`. */
export const valueCovers = (value, total) => Math.max(0, Math.min(Number(value) || 0, Number(total) || 0));
export function giftNoteLine({ cert, serviceId, serviceName, price }) {
  // A dollar certificate: `price` is this visit's share of it.
  // A dollar certificate: how to check it out, so the website takes off what was
  // actually used (shopsales.mjs). The Zapier emails read this note back too.
  const howTo = `At checkout: Gift Certificate discount, and ${cert.serial} in the item's note.`;
  if (cert.value) return `${GIFT_MARK} ${cert.serial}: ${usd(price)} off this visit. From a ${usd(cert.value)} certificate; take it off the total and charge only the rest (a first responder discount comes off first). ${howTo} [gift value ${price}]`;
  const amount = usd(price);
  return `${GIFT_MARK} ${cert.serial}: covers ${serviceName} (${amount}). Don't charge for it.` +
    (cert.kind === 'printed' && !cert.recorded ? ' Printed certificate: check the number against your records.' : '') +
    ` [gift ${serviceId}]`;   // wording fixed: the booking emails in Zapier read it back
}
/**
 * { serial, serviceName, price, serviceId, printed } from a booking's note, or null.
 * A dollar-value certificate: { serial, value, price: value, serviceId: null, serviceName: '' };
 * what it actually pays is valueCovers(value, the visit's total).
 */
export function giftFromNote(note) {
  const v = String(note || '').match(/GIFT CERTIFICATE (SBS-[A-Z0-9-]+): \$[\d,.]+ off this visit\.[^[]*\[gift value ([\d.]+)\]/);
  if (v) return { serial: v[1], value: Number(v[2]), price: Number(v[2]), serviceId: null, serviceName: '', printed: false };
  const m = String(note || '').match(/GIFT CERTIFICATE (SBS-[A-Z0-9-]+): covers (.+?) \(\$([\d,.]+)\)\. Don't charge for it\.( Printed certificate[^[]*)? \[gift ([A-Z0-9]+)\]/);
  return m ? { serial: m[1], serviceName: m[2], price: Number(m[3].replace(/,/g, '')), printed: !!m[4], serviceId: m[5] } : null;
}
