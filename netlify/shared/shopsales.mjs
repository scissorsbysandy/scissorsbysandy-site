/**
 * Gift certificates sold at the shop.
 *
 * Sandy rings up a printed certificate in Square as the "Gift Certificate"
 * item, picking the service it is for, and types the certificate number and
 * the recipient's name in the note ("SBS-023 John Smith"). Every few minutes
 * this reads her recent sales and writes each one down, so that when the
 * certificate is used to book online the website already knows the service
 * and that it was paid for, and the booking no longer asks her to check it.
 *
 * Records, in the same store as the website's own certificates:
 *   printed/SBS-023  -> { serial, serviceId, serviceName, to, orderId, soldAt, price }
 *   shopsale/<order> -> { at, serials, unnumbered }   orders already read
 *
 * A sale with no number in its note is left alone: the certificate still works
 * online, and the booking asks Sandy to check it, as before.
 */
import { PRINTED, normalizeSerial, linkCertificate, clientCertificates, lookupCertificate, ownerOf } from './redeem.mjs';

/** The "Gift Certificate" item in Square, made 3 Dec 2026. */
export const GIFT_ITEM = 'S2VZ6VE5YCPZVSWROBWKCGAO';
/** Each of its choices, and the service that choice is for. */
export const GIFT_FOR = {
  AT7CSM4LG5EAVEEZZ6PBTZUB: 'G4JZOME4BD7FALXANU2OTDGK', // The Executive
  DBVKGLIBLC7JNBCY3POUYTSG: 'ERJFFGMXRX3B4SW6ZAKSN3X5', // The Signature
  ORJVOMDQS4EZGOLQHPQC2JBL: '3HGRUTGNGEQEQMMRGLW7JYIK', // The Fresh Fade
  SZOXBE5BABBRJ6HRACCTKCUL: '66ULXO2X4RNYVH4LVQH3356B', // The Regiment
  BWNLNTS6T6OEHCEAMKGDU6R2: 'LNJVFE3TXRCNO7AAUIRF6JLA', // The Royal Roots
  TAJTKVCJOZEHTKURLLNTF55U: '37CVXAVTRTNXE36X5DIO27WF', // The Sovereign
  DWKXLGKYEEEVWFNXXHZ4GBLR: 'ZURPZH237BD55DIIFF2YOWKA', // The Regent
  HPTRGVWKPP4G57Q7LQFM4IRS: 'L7XIHBM6KSWAJSYAONHPLVCQ', // The Ambassador
  XDKYMKHSF5VWEXRCS2ECVZ7O: 'IHW3FIRZIQWGBL457QOWBMXM', // The Officer
  B77FBE44O77GMTWSQGPIU5J2: 'GJZNO47N4FAIDXOYDBFGN46I', // The Gentleman
  N5IP2T4M6MJLKGLRNKHXM2R3: 'KT26RM2NE7CHNEZ6YSCPEAG3', // The Diplomat
  C5NWONCHD3K7FBQTE2IUXLVZ: 'HI56BUDBSE5WKJFY33OUZBVJ', // The Majesty Hot Towel Straight-Razor Shave
  '5XQI7LHYHK4GDZM7QBYJY3DG': 'CFNEMC3HO7YDHPXPKPVQ2DGA', // The Royal Hot Towel Straight-Razor Shave
  LHSD36SURYCNSV7YB6F7S2AB: 'WDS26BGIDDD5D4E7MZTWYVYX', // The Statesman Beard Shaping
  WJB4M5TPL3W3ARVZ7TXZ2N4C: 'ZEQ3DI2J7GKK4L5CKQUCBEYP', // Mini Facial
  BTWILI4PTDCYLXENONRVVE74: '7LPRQDPYVVJWEBMXLLABCN2V', // Scalp Treatment
  URCEIJAYL7SHH5PLUKFKEXH7: 'V2W2YBV37OGAD7BILK6ZUE3J', // Nose Waxing
  '4LQMUG6IYNH4P7ONGNBP5MPJ': 'RJAFT6KQBA6Z2BCO7M5ZGPOS', // Ear Waxing
  P6DZSFZYLBDKLWYVP43BEFKG: 'SFAQRXJRFDUSOAOX56AFAJ34', // Eyebrow Waxing
  PAUG5HKUUOA3IM3N3Z5TTOME: 'IMA7CYOPBBT3SEAGSN6KIYBA', // Grey Blending
};

/**
 * The "Dollar Amount" choice of the Gift Certificate item (18 Dec 2026): a printed
 * certificate written out for a value instead of a service. Sandy types the
 * amount at the register; that price becomes the certificate's balance.
 */
export const GIFT_VALUE = 'DQQTWAFBBOMKW3EA7FIZ2BZM';
/** Is this sale line one of the Gift Certificate item's choices? */
export const isGiftLine = (li) => !!GIFT_FOR[li?.catalog_object_id] || li?.catalog_object_id === GIFT_VALUE;

const isPrinted = (serial) => /^SBS-\d{3}$/.test(serial) && !!PRINTED(Number(serial.slice(4)));

/**
 * "SBS-023 John Smith", "#23 - John Smith", "sbs 23, John", "23 John Smith"
 *   -> { serials: ['SBS-023'], to: 'John Smith' }
 * Only numbers Sandy actually printed count, so a stray number is ignored.
 */
export function readNote(text) {
  const s = String(text || '');
  const serials = [];
  const rest = s.replace(/(?:\bSBS[\s#-]*|#\s*)?\b(\d{1,3})\b/gi, (whole, d) => {
    const serial = normalizeSerial(d);
    if (!isPrinted(serial)) return whole;
    if (!serials.includes(serial)) serials.push(serial);
    return ' ';
  });
  const to = rest.replace(/\b(for|to|gift|cert(ificate)?|no\.?|number)\b/gi, ' ')
    .replace(/[^\p{L}\p{M}' .-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s.'-]+|[\s.'-]+$/g, '').trim();
  return { serials, to: to.slice(0, 60) };
}

/** Notes Sandy may have typed on a sale: on the item, and on the payment. */
async function paymentNotes(square, order) {
  const notes = [];
  for (const t of order.tenders || []) {
    if (t.note) notes.push(t.note);
    else if (t.id) {
      try { const { payment } = await square('/v2/payments/' + encodeURIComponent(t.id)); if (payment?.note) notes.push(payment.note); } catch { /* the item note may still have it */ }
    }
  }
  return notes;
}

/**
 * Write down the certificates in one completed order.
 * -> { serials: [...recorded], unnumbered: n }
 */
export async function recordOrder(order, { square, store, serviceName }) {
  const lines = (order.line_items || []).filter(isGiftLine);
  const out = { serials: [], unnumbered: 0 };
  if (!lines.length) return out;
  const fallback = lines.length === 1 ? (await paymentNotes(square, order)).join(' ') : '';
  for (const li of lines) {
    const qty = Math.max(1, Math.round(Number(li.quantity) || 1));
    let note = readNote(li.note);
    if (!note.serials.length && fallback) note = readNote(fallback);
    const soldService = GIFT_FOR[li.catalog_object_id] || null;
    // Sold as the Dollar Amount choice: the price typed in is the certificate's value.
    const cents = Number(li.base_price_money?.amount);
    const value = li.catalog_object_id === GIFT_VALUE && cents > 0 ? Math.round(cents) / 100 : 0;
    for (let i = 0; i < qty; i++) {
      const serial = note.serials[i];
      if (!serial) { out.unnumbered++; continue; }
      // A pre-printed certificate (The Majesty, The Executive) is for what it says on it.
      const fixed = PRINTED(Number(serial.slice(4))).serviceId;
      const serviceId = fixed || soldService;
      if (!serviceId && !value) { out.unnumbered++; continue; }
      const rec = {
        serial, serviceId, serviceName: serviceId ? await serviceName(serviceId) : '', to: note.serials.length === 1 ? note.to : '',
        orderId: order.id, soldAt: order.closed_at || order.created_at, price: li.base_price_money?.amount ?? null,
        ...(value && !fixed ? { value } : {}),
        ...(fixed && soldService && fixed !== soldService ? { rungUpAs: soldService } : {}),
        ...(fixed && value ? { rungUpAs: 'dollar amount' } : {}),
      };
      const res = await store.setJSON('printed/' + serial, rec, { onlyIfNew: true });
      if (!res || res.modified !== false) out.serials.push(serial);
    }
  }
  return out;
}

/**
 * Certificates sold at the shop that the sweep cannot see, because the sale was
 * rung up as the service itself instead of the "Gift Certificate" item.
 * Tracked by number only, no names.
 */
export const LOGGED_BY_HAND = [
  // Rung up as the Majesty service, $75 card, Dec 3 2026.
  { serial: 'SBS-002', orderId: 'Xl7iPwX9hm79mbSnJVjrw8SEbkJZY', soldAt: '2026-12-03T15:04:43.730Z', price: 7500 },
  // Sold at the shop, not rung up in Square; reported Dec 11 2026 (certificates dated 12-26).
  // SBS-003 is a pre-printed Majesty; SBS-023 was written out for The Gentleman.
  { serial: 'SBS-003', orderId: null, soldAt: '2026-12-11T12:00:00.000Z', price: null },
  { serial: 'SBS-023', serviceId: 'GJZNO47N4FAIDXOYDBFGN46I', orderId: null, soldAt: '2026-12-11T12:00:00.000Z', price: null },
  // Same day: SBS-022 has "$100.00" written in, not a service: a $100 balance, used over one or more visits.
  { serial: 'SBS-022', value: 100, orderId: null, soldAt: '2026-12-11T12:00:00.000Z', price: null },
  // Sold at the shop, not rung up in Square; reported Dec 17 2026 (certificate dated 12-15).
  // SBS-024 has "$200.00" written in: a $200 balance, used over one or more visits.
  { serial: 'SBS-024', value: 200, orderId: null, soldAt: '2026-12-15T12:00:00.000Z', price: null },
  // Rung up in Square Dec 17 2026 with no number in the note; reported the same day.
  // SBS-025 is The Diplomat (Gift Certificate, The Diplomat, $80).
  { serial: 'SBS-025', serviceId: 'KT26RM2NE7CHNEZ6YSCPEAG3', orderId: 'ZClIdDl3AwgUiSqDfUYg6E7L1RbZY', soldAt: '2026-12-17T18:44:39.826Z', price: 8000 },
  // SBS-026 has "$100.00" written in: a $100 balance (rung up as 2 x Gift Certificate, The Signature).
  { serial: 'SBS-026', value: 100, orderId: 'LhCRde4BX0VQeYr7bCeVrv8rJAaZY', soldAt: '2026-12-17T18:47:42.431Z', price: 10000 },
];

/** Write down the certificates above if they are not on record yet. -> [...serials written] */
export async function logByHand({ store, serviceName, list = LOGGED_BY_HAND }) {
  const written = [];
  for (const s of list) {
    if (!isPrinted(s.serial)) continue;
    if (await store.get('printed/' + s.serial, { type: 'json' })) continue;
    const serviceId = PRINTED(Number(s.serial.slice(4))).serviceId || s.serviceId || null;
    const rec = {
      serial: s.serial, serviceId, serviceName: serviceId ? await serviceName(serviceId) : '', to: '',
      orderId: s.orderId || null, soldAt: s.soldAt, price: s.price ?? null, loggedByHand: true,
      ...(s.value && !serviceId ? { value: s.value } : {}),
    };
    const res = await store.setJSON('printed/' + s.serial, rec, { onlyIfNew: true });
    if (!res || res.modified !== false) written.push(s.serial);
  }
  return written;
}

/* ------------------------------------------------------------------------
 * Certificates used at the chair (15 Dec 2026).
 *
 * At checkout Sandy rings up the visit as usual, applies the "Gift
 * Certificate" discount for the amount the certificate pays, and types the
 * certificate number in the note ("SBS-022", "22" or "W001"). If the client is
 * a first responder she applies that discount first, so the certificate only
 * pays what is left. The sweep reads the checkout and writes down what the
 * certificate paid, whatever the visit was booked through:
 *   chair/SBS-022   -> { uses: { <orderId>: { amount, day, at, replaces? } } }
 *   chairuse/<order> -> the checkout, once read
 * A dollar certificate's balance goes down by what the discount took; a
 * certificate for a service is used. If the visit was booked online with the
 * certificate, the checkout replaces the share the booking set aside
 * (`replaces`: that booking), so nothing is counted twice and the balance is
 * what Sandy actually took off.
 * ---------------------------------------------------------------------- */

/** The discount Sandy applies at checkout (variable amount, made 15 Dec 2026). */
export const isGiftDiscount = (d) => /^\s*gift\s*cert/i.test(String(d?.name || ''));
const issued = (serial) => /^SBS-(W\d{3,4}|TEST-\d{3,4})$/.test(serial) || isPrinted(serial);

/**
 * Certificate numbers in checkout notes. "SBS-022", "#22", "W001" count anywhere
 * in a note; a bare "22" only when it is the whole note (give or take words like
 * "gift cert" or "first responder"), so a date or a time in a note Square or the
 * website wrote ("appointment Fri, Dec 11, 6:00 PM") is never read as one.
 * Dollar figures ("$25") are never numbers.
 */
export function readUseNote(notes) {
  const serials = [];
  const add = (s) => { if (s && issued(s) && !serials.includes(s)) serials.push(s); };
  for (const note of [].concat(notes || [])) {
    let t = String(note || '').replace(/\$\s*\d[\d,]*(\.\d+)?/g, ' ');
    t = t.replace(/\bSBS[\s#-]*(W|TEST[\s#-]*)?\s*(\d{1,4})\b|\b(W|TEST[\s#-]*)\s*#?\s*(\d{1,4})\b|#\s*(\d{1,3})\b/gi,
      (w, k1, d1, k2, d2, d3) => {
        const k = (k1 || k2 || '').replace(/[\s#-]/g, '');
        add(normalizeSerial(k + (d1 || d2 || d3)));
        return ' ';
      });
    const rest = t.replace(/\b(gift|cert(ificate)?s?|no\.?|num(ber)?|first|responders?|discount|used?|paid|for|off)\b/gi, ' ').replace(/[^0-9A-Za-z]+/g, ' ').trim();
    if (/^\d{1,3}$/.test(rest)) add(normalizeSerial(rest));
  }
  return serials;
}

const shopDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(iso));

/** The online booking for this same day that held the certificate, if any. */
async function sameDayBooking(serial, day, { square, store }) {
  const held = await store.get('redeemed/' + serial, { type: 'json' });
  const ids = [held?.bookingId, ...Object.keys(held?.uses || {})].filter((k) => k && k !== 'pending' && !k.startsWith('pending:'));
  for (const id of ids) {
    try {
      const { booking } = await square('/v2/bookings/' + encodeURIComponent(id));
      if (booking?.start_at && shopDay(booking.start_at) === day) return id;
    } catch { /* not a booking Square knows: nothing to replace */ }
  }
  return '';
}

/**
 * Write down what a certificate paid in one completed checkout.
 * -> { orderId, serials, amount, recorded: true|false }, or null if no certificate was used.
 */
export async function recordUse(order, { square, store, bookingLive = liveBooking(square), now = () => new Date() }) {
  const disc = (order.discounts || []).filter(isGiftDiscount);
  if (!disc.length) return null;
  const amount = disc.reduce((a, d) => a + Number(d.applied_money?.amount ?? d.amount_money?.amount ?? 0), 0) / 100;
  const notes = [order.ticket_name, ...disc.map((d) => d.name), ...(order.line_items || []).map((li) => li.note)].filter(Boolean);
  let serials = readUseNote(notes);
  if (!serials.length) serials = readUseNote(await paymentNotes(square, order));
  const at = order.closed_at || order.created_at;
  const day = shopDay(at);
  const customerId = order.customer_id || '';
  // No number typed: the certificate saved to the client on the sale, if they have one.
  let fromProfile = false;
  if (!serials.length && customerId) {
    const saved = await pickSaved(customerId, day, { square, store, bookingLive, now });
    if (saved) { serials = [saved]; fromProfile = true; }
  }
  const out = { orderId: order.id, serials, amount, recorded: false, ...(fromProfile ? { fromProfile } : {}) };
  // No number, or two certificates on one checkout: Sandy would need to say which paid what.
  if (serials.length !== 1 || !(amount > 0)) return out;
  const serial = serials[0];
  const replaces = await sameDayBooking(serial, day, { square, store });
  const key = 'chair/' + serial;
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(key, { type: 'json' });
    const uses = { ...(cur?.data?.uses || {}), [order.id]: { amount, day, at, ...(replaces ? { replaces } : {}) } };
    const res = cur ? await store.setJSON(key, { uses }, { onlyIfMatch: cur.etag }) : await store.setJSON(key, { uses }, { onlyIfNew: true });
    if (!res || res.modified !== false) {
      // Its first use saves it to the client on the sale (never moves it from another).
      if (customerId) await linkCertificate(serial, customerId, { store, now, via: 'checkout ' + order.id }).catch((err) => console.error('certificate not saved to client:', err.message));
      return { ...out, serial, recorded: true, ...(replaces ? { replaces } : {}) };
    }
  }
  throw new Error('could not record certificate ' + serial);
}

/** Does a booking still stand (not cancelled, declined or a no-show)? */
function liveBooking(square) {
  return async (id) => {
    try {
      const { booking } = await square('/v2/bookings/' + encodeURIComponent(id));
      return !(String(booking?.status).startsWith('CANCELLED') || booking?.status === 'DECLINED' || booking?.status === 'NO_SHOW');
    } catch (err) { return !(err.status === 400 || err.status === 404); }
  };
}

/**
 * The client's saved certificate this checkout used: the one their booking for
 * today held, otherwise the oldest with something left on it.
 */
async function pickSaved(customerId, day, { square, store, bookingLive, now }) {
  const serials = await clientCertificates(customerId, store);
  for (const serial of serials) if (await sameDayBooking(serial, day, { square, store })) return serial;
  for (const serial of serials) {
    const c = await lookupCertificate(serial, { store, bookingLive, now });
    if (c.status === 'valid') return serial;
  }
  return '';
}

/**
 * Certificates booked online before they were saved to clients (15 Dec 2026):
 * each is saved to the client of the booking holding it. -> [...serials saved]
 */
export async function linkHeld({ square, store, now = () => new Date() }) {
  const linked = [];
  const { blobs = [] } = (await store.list({ prefix: 'redeemed/' })) || {};
  for (const { key } of blobs) {
    if (!key.startsWith('redeemed/')) continue;
    const serial = key.slice('redeemed/'.length);
    if (await ownerOf(serial, store)) continue;
    const held = await store.get(key, { type: 'json' });
    const ids = [held?.bookingId, ...Object.keys(held?.uses || {})].filter((k) => k && k !== 'pending' && !k.startsWith('pending:'));
    for (const id of ids) {
      try {
        const { booking } = await square('/v2/bookings/' + encodeURIComponent(id));
        if (!booking?.customer_id || String(booking.status).startsWith('CANCELLED') || booking.status === 'DECLINED') continue;
        await linkCertificate(serial, booking.customer_id, { store, now, via: 'booking ' + id });
        linked.push(serial);
        break;
      } catch { /* try its next booking */ }
    }
  }
  return linked;
}

/**
 * Every few minutes: shop sales of the last three days not yet read, and
 * checkouts where a certificate paid for the visit.
 * -> { orders, recorded: [...serials], unnumbered, byHand: [...serials], used: [...] }
 */
export async function sweepShopSales({ square, store, locationId, now = () => new Date(), serviceName }) {
  const since = new Date(now().getTime() - 3 * 86400000).toISOString();
  const report = { orders: 0, recorded: [], unnumbered: 0, byHand: [], used: [], linked: [] };
  try { report.byHand = await logByHand({ store, serviceName }); } catch (err) { console.error('logging by hand failed:', err.message); }
  try { report.linked = await linkHeld({ square, store, now }); } catch (err) { console.error('saving booked certificates to clients failed:', err.message); }
  let cursor;
  for (let page = 0; page < 5; page++) {
    const res = await square('/v2/orders/search', {
      method: 'POST',
      body: {
        location_ids: [locationId],
        query: {
          filter: { state_filter: { states: ['COMPLETED'] }, date_time_filter: { closed_at: { start_at: since } } },
          sort: { sort_field: 'CLOSED_AT', sort_order: 'DESC' },
        },
        limit: 100,
        ...(cursor ? { cursor } : {}),
      },
    });
    for (const order of res.orders || []) {
      if ((order.discounts || []).some(isGiftDiscount) && !(await store.get('chairuse/' + order.id, { type: 'json' }))) {
        try {
          const used = await recordUse(order, { square, store, now });
          if (used) {
            report.used.push(used);
            await store.setJSON('chairuse/' + order.id, { at: now().toISOString(), ...used });
          }
        } catch (err) { console.error('certificate use not recorded:', order.id, err.message); }
      }
      if (!(order.line_items || []).some(isGiftLine)) continue;
      const key = 'shopsale/' + order.id;
      if (await store.get(key, { type: 'json' })) continue;
      report.orders++;
      const done = await recordOrder(order, { square, store, serviceName });
      report.recorded.push(...done.serials);
      report.unnumbered += done.unnumbered;
      await store.setJSON(key, { at: now().toISOString(), serials: done.serials, unnumbered: done.unnumbered });
    }
    cursor = res.cursor;
    if (!cursor) break;
  }
  return report;
}
