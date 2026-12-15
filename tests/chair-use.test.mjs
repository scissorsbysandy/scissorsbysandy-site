// Certificates used at the chair: Sandy applies the "Gift Certificate" discount
// at checkout in Square with the certificate number in the note, and the sweep
// takes it off the certificate. Invented numbers and orders.
process.env.SQUARE_ACCESS_TOKEN = 'test-token-not-real';
import { readUseNote, recordUse, sweepShopSales, isGiftDiscount } from '../netlify/shared/shopsales.mjs';
import { lookupCertificate } from '../netlify/shared/redeem.mjs';

let bad = 0;
const check = (l, c, d = '') => { if (!c) { bad++; console.log(`FAIL  ${l}`); if (d) console.log('        ' + String(d).slice(0, 300)); } else console.log(`PASS  ${l}`); };
function memoryStore() {
  const m = new Map(); let n = 0;
  return {
    m,
    async get(k) { return m.has(k) ? JSON.parse(m.get(k).v) : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: JSON.parse(m.get(k).v), etag: m.get(k).e } : null; },
    async setJSON(k, v, o = {}) {
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      if (o.onlyIfMatch && (!m.has(k) || m.get(k).e !== o.onlyIfMatch)) return { modified: false };
      m.set(k, { v: JSON.stringify(v), e: 'e' + (++n) }); return { modified: true };
    },
    async delete(k) { m.delete(k); },
    async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
  };
}
const now = () => new Date('2026-12-20T20:00:00Z');
const live = async () => true;
const FADE = '3HGRUTGNGEQEQMMRGLW7JYIK', GENT = 'GJZNO47N4FAIDXOYDBFGN46I';
const giftDisc = (cents, extra = {}) => ({ uid: 'g', name: 'Gift Certificate', type: 'VARIABLE_AMOUNT', applied_money: { amount: cents }, ...extra });
const frDisc = { uid: 'f', name: 'First Responder', type: 'FIXED_AMOUNT', applied_money: { amount: 500 } };
const order = (id, { cents = 4500, note = '', disc, closed = '2026-12-20T16:30:00Z', tenders = [] } = {}) => ({
  id, closed_at: closed, tenders,
  line_items: [{ catalog_object_id: FADE, name: 'The Fresh Fade', quantity: '1', base_price_money: { amount: 5000 }, ...(note ? { note } : {}) }],
  discounts: disc || [frDisc, giftDisc(cents)],
});
const noSquare = async (p) => { throw Object.assign(new Error('no ' + p), { status: 404 }); };

// ---- the discount and the note ----
check('the Gift Certificate discount is recognised', isGiftDiscount({ name: 'Gift Certificate' }) && isGiftDiscount({ name: 'gift cert' }) && !isGiftDiscount({ name: 'First Responder' }));
check('a number typed alone', readUseNote('22').join() === 'SBS-022');
check('a number with words and an amount', readUseNote('Gift cert 22, first responder, $45').join() === 'SBS-022');
check('a website certificate', readUseNote('W1').join() === 'SBS-W001' && readUseNote('sbs-w001').join() === 'SBS-W001');
check('a date or time in an automatic note is not a number', readUseNote('Scissors by Sandy, appointment Fri, Dec 11, 6:00 PM').length === 0);
check('a bare number among other words is not trusted', readUseNote('22 John').length === 0);
check('a number never printed is ignored', readUseNote('99').length === 0);

// ---- a printed $100 certificate, a first responder, booked by text ----
let store = memoryStore();
await store.setJSON('printed/SBS-022', { serial: 'SBS-022', serviceId: null, value: 100, soldAt: '2026-12-11T12:00:00Z' });
let c = await lookupCertificate('22', { store, bookingLive: live, now });
check('the $100 certificate starts at $100', c.balance === 100, JSON.stringify(c));
let u = await recordUse(order('O1', { note: '22' }), { square: noSquare, store });
check('Fresh Fade $50, first responder $5 off, the certificate pays $45', u.recorded && u.serial === 'SBS-022' && u.amount === 45, JSON.stringify(u));
c = await lookupCertificate('22', { store, bookingLive: live, now });
check('...and $55 is left on it', c.balance === 55 && c.status === 'valid', JSON.stringify(c));
u = await recordUse(order('O2', { cents: 5500, closed: '2026-12-27T16:00:00Z', note: 'SBS-022' }), { square: noSquare, store });
c = await lookupCertificate('22', { store, bookingLive: live, now });
check('a second visit uses the last $55: spent', c.balance === 0 && c.status === 'spent', JSON.stringify(c));

// ---- the same checkout read twice ----
store = memoryStore();
await store.setJSON('printed/SBS-022', { serial: 'SBS-022', serviceId: null, value: 100 });
const o3 = order('O3', { note: '22' });
const sq = async (path) => {
  if (path === '/v2/orders/search') return { orders: [o3] };
  throw Object.assign(new Error('no ' + path), { status: 404 });
};
let rep = await sweepShopSales({ square: sq, store, locationId: 'L', now, serviceName: async () => '' });
await sweepShopSales({ square: sq, store, locationId: 'L', now, serviceName: async () => '' });
c = await lookupCertificate('22', { store, bookingLive: live, now });
check('the sweep reads each checkout once', rep.used.length === 1 && c.balance === 55, JSON.stringify({ rep, c }));

// ---- a website $100 certificate booked online, checked out with a first responder discount ----
store = memoryStore();
await store.setJSON('GIFT-AAAA2222', { ref: 'GIFT-AAAA2222', serial: 'SBS-W001', status: 'paid', value: 100, serviceId: null, validThrough: 'December 15, 2028' });
await store.setJSON('serial/SBS-W001', { ref: 'GIFT-AAAA2222' });
// The online booking set aside the full $50 (online prices have no first responder discount).
await store.setJSON('redeemed/SBS-W001', { uses: { BOOK1: { amount: 50, at: '2026-12-18T12:00:00Z' } } });
c = await lookupCertificate('W1', { store, bookingLive: live, now });
check('booked online: $50 set aside, $50 left', c.balance === 50, JSON.stringify(c));
const sqBook = async (path) => {
  if (path === '/v2/bookings/BOOK1') return { booking: { id: 'BOOK1', start_at: '2026-12-20T16:00:00Z' } };
  throw Object.assign(new Error('no ' + path), { status: 404 });
};
u = await recordUse(order('O4', { note: 'W001' }), { square: sqBook, store });
check('the checkout replaces that booking\'s share', u.recorded && u.replaces === 'BOOK1', JSON.stringify(u));
c = await lookupCertificate('W1', { store, bookingLive: live, now });
check('...so $55 is left, not $5: counted once, at what Sandy took off', c.balance === 55, JSON.stringify(c));

// A booking on another day is a different visit: both count.
store = memoryStore();
await store.setJSON('GIFT-AAAA2222', { ref: 'GIFT-AAAA2222', serial: 'SBS-W001', status: 'paid', value: 100, serviceId: null, validThrough: 'December 15, 2028' });
await store.setJSON('serial/SBS-W001', { ref: 'GIFT-AAAA2222' });
await store.setJSON('redeemed/SBS-W001', { uses: { BOOK2: { amount: 50, at: '2026-12-18T12:00:00Z' } } });
const sqLater = async (path) => {
  if (path === '/v2/bookings/BOOK2') return { booking: { id: 'BOOK2', start_at: '2027-01-08T16:00:00Z' } };
  throw Object.assign(new Error('no ' + path), { status: 404 });
};
u = await recordUse(order('O5', { note: 'W1' }), { square: sqLater, store });
c = await lookupCertificate('W1', { store, bookingLive: live, now });
check('a booking on another day stays set aside', !u.replaces && c.balance === 5, JSON.stringify({ u, c }));

// ---- a printed service certificate used at the chair ----
store = memoryStore();
await store.setJSON('printed/SBS-023', { serial: 'SBS-023', serviceId: GENT, serviceName: 'The Gentleman' });
c = await lookupCertificate('23', { store, bookingLive: live, now });
check('The Gentleman certificate is good before the visit', c.status === 'valid');
await recordUse(order('O6', { cents: 8000, disc: [giftDisc(8000)], note: '#23' }), { square: noSquare, store });
c = await lookupCertificate('23', { store, bookingLive: live, now });
check('...and used once Sandy checks it out at the chair', c.status === 'used', JSON.stringify(c));

// ---- what is not written down ----
store = memoryStore();
u = await recordUse(order('O7'), { square: async () => ({ payment: { note: 'Scissors by Sandy, appointment Fri, Dec 11, 6:00 PM' } }), store });
check('no number typed: nothing is taken off any certificate', !u.recorded && u.serials.length === 0 && ![...store.m.keys()].some((k) => k.startsWith('chair/')), JSON.stringify(u));
u = await recordUse(order('O8', { note: 'SBS-022 and SBS-023' }), { square: noSquare, store });
check('two numbers on one checkout: left for Sandy, not guessed', !u.recorded && u.serials.length === 2);
u = await recordUse({ id: 'O9', closed_at: '2026-12-20T16:00:00Z', discounts: [frDisc], line_items: [] }, { square: noSquare, store });
check('a checkout without the Gift Certificate discount is ignored', u === null);
u = await recordUse({ id: 'O10', closed_at: '2026-12-20T16:00:00Z', tenders: [{ note: '22' }], discounts: [giftDisc(3000)], line_items: [{ name: 'x' }] }, { square: noSquare, store });
check('the number typed in the payment note is read too', u.recorded && u.serial === 'SBS-022' && u.amount === 30, JSON.stringify(u));

console.log(bad ? `\n${bad} check(s) failed` : '\nall checks pass');
process.exit(bad ? 1 : 0);
