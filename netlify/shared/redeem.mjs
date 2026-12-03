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
 *                 says which of their services it is for.
 *   SBS-TEST-001  preview purchases only (they live in the preview store).
 *
 * Records, in the same store as the purchases:
 *   serial/SBS-W001   -> { ref }   written when the certificate is numbered
 *   redeemed/SBS-W001 -> { bookingId, idem, serviceId, at }   the hold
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
    return { ...base, status: (await busy()) ? 'used' : 'valid' };
  }

  const p = PRINTED(Number(serial.slice(4)));
  if (!p) return { serial, status: 'unknown' };
  const base = { serial, kind: 'printed', serviceId: p.serviceId,
    serviceName: p.serviceId === MAJESTY ? 'The Majesty Hot Towel Shave' : p.serviceId === EXECUTIVE ? 'The Executive' : '' };
  // Sold at the shop and rung up as a Gift Certificate in Square (shopsales.mjs):
  // the service and the sale are on record, so Sandy has nothing to check.
  const sold = await store.get('printed/' + serial, { type: 'json' });
  if (sold?.serviceId) {
    Object.assign(base, { recorded: true, serviceId: p.serviceId || sold.serviceId,
      serviceName: p.serviceId ? base.serviceName : (sold.serviceName || ''), ...(sold.to ? { to: sold.to } : {}) });
  }
  return { ...base, status: (await busy()) ? 'used' : 'valid' };
}

const bad = (msg, extra = {}) => Object.assign(new Error(msg), { status: 400 }, extra);
export const MSG = {
  unknown: "I can't find that certificate number. Please check it, or call or text me at (848) 230-5995",
  used: 'That certificate is already booked for another visit. Please call or text me at (848) 230-5995',
  expired: 'That certificate has expired. Please call or text me at (848) 230-5995 and I’ll sort it out',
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

/** Hold the certificate for a booking about to be made. Fails if another booking holds it. */
export async function reserve(serial, { store, serviceId, idem = '', bookingLive, now = () => new Date() }) {
  const key = 'redeemed/' + serial;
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
export async function attach(serial, bookingId, { store, serviceId, idem = '', now = () => new Date() }) {
  await store.setJSON('redeemed/' + serial, { bookingId, idem, serviceId, at: now().toISOString() });
}
/** Free it again, but only if this booking (or this booking request) is the one holding it. */
export async function release(serial, { store, bookingId = '', idem = '' }) {
  const cur = await store.get('redeemed/' + serial, { type: 'json' });
  if (!cur) return false;
  if ((bookingId && cur.bookingId === bookingId) || (idem && cur.idem === idem && cur.bookingId === PENDING)) {
    await store.delete('redeemed/' + serial);
    return true;
  }
  return false;
}

/* The line in Sandy's booking note. The emails, the checkout and the page read it back. */
export const GIFT_MARK = 'GIFT CERTIFICATE';
export function giftNoteLine({ cert, serviceId, serviceName, price }) {
  const amount = '$' + (Math.round(Number(price) * 100) / 100).toFixed(2).replace(/\.00$/, '');
  return `${GIFT_MARK} ${cert.serial}: covers ${serviceName} (${amount}). Don't charge for it.` +
    (cert.kind === 'printed' && !cert.recorded ? ' Printed certificate: check the number against your records.' : '') +
    ` [gift ${serviceId}]`;
}
/** { serial, serviceName, price, serviceId, printed } from a booking's note, or null. */
export function giftFromNote(note) {
  const m = String(note || '').match(/GIFT CERTIFICATE (SBS-[A-Z0-9-]+): covers (.+?) \(\$([\d,.]+)\)\. Don't charge for it\.( Printed certificate[^[]*)? \[gift ([A-Z0-9]+)\]/);
  return m ? { serial: m[1], serviceName: m[2], price: Number(m[3].replace(/,/g, '')), printed: !!m[4], serviceId: m[5] } : null;
}
