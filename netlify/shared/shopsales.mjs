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
import { PRINTED, normalizeSerial } from './redeem.mjs';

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
  C5NWONCHD3K7FBQTE2IUXLVZ: 'HI56BUDBSE5WKJFY33OUZBVJ', // The Majesty Hot Towel Shave
  '5XQI7LHYHK4GDZM7QBYJY3DG': 'CFNEMC3HO7YDHPXPKPVQ2DGA', // The Royal Hot Towel Shave
  LHSD36SURYCNSV7YB6F7S2AB: 'WDS26BGIDDD5D4E7MZTWYVYX', // The Statesman Beard Shaping
  WJB4M5TPL3W3ARVZ7TXZ2N4C: 'ZEQ3DI2J7GKK4L5CKQUCBEYP', // Mini Facial
  BTWILI4PTDCYLXENONRVVE74: '7LPRQDPYVVJWEBMXLLABCN2V', // Scalp Treatment
  URCEIJAYL7SHH5PLUKFKEXH7: 'V2W2YBV37OGAD7BILK6ZUE3J', // Nose Waxing
  '4LQMUG6IYNH4P7ONGNBP5MPJ': 'RJAFT6KQBA6Z2BCO7M5ZGPOS', // Ear Waxing
  P6DZSFZYLBDKLWYVP43BEFKG: 'SFAQRXJRFDUSOAOX56AFAJ34', // Eyebrow Waxing
  PAUG5HKUUOA3IM3N3Z5TTOME: 'IMA7CYOPBBT3SEAGSN6KIYBA', // Grey Blending
};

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
  const lines = (order.line_items || []).filter((li) => GIFT_FOR[li.catalog_object_id]);
  const out = { serials: [], unnumbered: 0 };
  if (!lines.length) return out;
  const fallback = lines.length === 1 ? (await paymentNotes(square, order)).join(' ') : '';
  for (const li of lines) {
    const qty = Math.max(1, Math.round(Number(li.quantity) || 1));
    let note = readNote(li.note);
    if (!note.serials.length && fallback) note = readNote(fallback);
    const soldService = GIFT_FOR[li.catalog_object_id];
    for (let i = 0; i < qty; i++) {
      const serial = note.serials[i];
      if (!serial) { out.unnumbered++; continue; }
      // A pre-printed certificate (The Majesty, The Executive) is for what it says on it.
      const fixed = PRINTED(Number(serial.slice(4))).serviceId;
      const serviceId = fixed || soldService;
      const rec = {
        serial, serviceId, serviceName: await serviceName(serviceId), to: note.serials.length === 1 ? note.to : '',
        orderId: order.id, soldAt: order.closed_at || order.created_at, price: li.base_price_money?.amount ?? null,
        ...(fixed && fixed !== soldService ? { rungUpAs: soldService } : {}),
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

/**
 * Every few minutes: shop sales of the last three days not yet read.
 * -> { orders, recorded: [...serials], unnumbered, byHand: [...serials] }
 */
export async function sweepShopSales({ square, store, locationId, now = () => new Date(), serviceName }) {
  const since = new Date(now().getTime() - 3 * 86400000).toISOString();
  const report = { orders: 0, recorded: [], unnumbered: 0, byHand: [] };
  try { report.byHand = await logByHand({ store, serviceName }); } catch (err) { console.error('logging by hand failed:', err.message); }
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
      if (!(order.line_items || []).some((li) => GIFT_FOR[li.catalog_object_id])) continue;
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
