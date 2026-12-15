// A gift certificate bought online for a dollar amount (15 Dec 2026):
// priced by its amount, numbered and emailed like any other, printed with the
// amount on it, and spent across visits like the printed dollar certificates.
import { createGift, settle, readOrder, valueName } from '../netlify/shared/gift.mjs';
import { lookupCertificate, matchCertificate, reserve, attach, release, valueCovers, giftNoteLine } from '../netlify/shared/redeem.mjs';
import { renderCertificate } from '../netlify/shared/certificate.mjs';

let bad = 0;
const check = (l, c, d = '') => { if (!c) { bad++; console.log(`FAIL  ${l}`); if (d) console.log('        ' + String(d).slice(0, 300)); } else console.log(`PASS  ${l}`); };
function memoryStore() {
  const m = new Map(); let n = 0;
  return {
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
let paid = false, linkBody = null, catalogAsked = false;
const square = async (path, opts = {}) => {
  if (path.startsWith('/v2/catalog/')) { catalogAsked = true; throw new Error('a dollar certificate never needs the catalog'); }
  if (path === '/v2/online-checkout/payment-links') { linkBody = opts.body; return { payment_link: { id: 'PL1', order_id: 'ORD1', url: 'https://square.link/u/x' } }; }
  if (path === '/v2/orders/ORD1') return { order: paid
    ? { id: 'ORD1', tenders: [{ id: 'T' }], net_amount_due_money: { amount: 0 }, total_money: { amount: 10000 }, updated_at: '2026-12-15T15:00:00Z' }
    : { id: 'ORD1', tenders: [], net_amount_due_money: { amount: 10000 } } };
  throw new Error('unexpected ' + path);
};
const setup = async () => ({ locationId: 'LOC' });
const mails = [];
const BUY = { service: '', amount: 100, to: 'Dad', firstName: 'Jane', email: 'jane@example.com' };

/* ---- what the buyer typed ---- */
const why = (b) => { try { readOrder(b); return ''; } catch (e) { return e.status + ' ' + e.message; } };
check('an amount needs no service', why(BUY) === '');
check('$20 is the least', why({ ...BUY, amount: 19 }).startsWith('400 Please choose an amount from $20 to $1,000'));
check('$1,000 is the most', why({ ...BUY, amount: 1001 }).startsWith('400 Please choose an amount'));
check('whole dollars only', why({ ...BUY, amount: 50.5 }).startsWith('400 Please choose an amount'));
check('nothing at all still asks', why({ ...BUY, amount: '' }).startsWith('400 Please choose a service or an amount'));
check('the amount wins over a stray service', readOrder({ ...BUY, service: 'HI56BUDBSE5WKJFY33OUZBVJ' }).service === '');

/* ---- buying ---- */
const store = memoryStore();
const r = await createGift(BUY, { square, setup, store, site: 'https://scissorsbysandy.com' });
const li = linkBody?.order?.line_items?.[0];
check('charges exactly the amount', li?.base_price_money?.amount === 10000 && li.base_price_money.currency === 'USD', JSON.stringify(li));
check('Square never asked for a catalog price', !catalogAsked);
check('reads as a gift certificate in Square', li?.name === 'Gift certificate: $100 toward any service', li?.name);
const rec = await store.get(r.ref);
check('the purchase remembers the amount', rec.value === 100 && rec.serviceId === null && rec.serviceName === valueName(100), JSON.stringify(rec));
check('a big amount reads well', valueName(1000) === '$1,000 toward any service');

/* ---- paid ---- */
paid = true;
const p = await settle(r.ref, { square, store, mail: async (m) => mails.push(m) });
check('paid, numbered, the page sees the amount', p.paid && p.serial === 'SBS-W001' && p.value === 100 && p.service === '$100 toward any service', JSON.stringify(p));
check('one email, carrying the amount', mails.length === 1 && mails[0].gift.value === 100 && mails[0].gift.serviceName === '$100 toward any service');
const png = await renderCertificate({ serviceName: rec.serviceName, value: 100, to: 'Dad', serial: 'SBS-W001', validThrough: 'December 15, 2028' });
check('the certificate prints', png && png.length > 100000, png?.length);

/* ---- spending it, visit by visit ---- */
const now = () => new Date('2026-12-20T15:00:00Z');
const live = new Set();
const bookingLive = async (id) => live.has(id);
const SIG = 'ERJFFGMXRX3B4SW6ZAKSN3X5';
let c = await lookupCertificate('w1', { store, bookingLive, now });
check('a dollar certificate looks up with its balance', c.status === 'valid' && c.kind === 'online' && c.value === 100 && c.balance === 100 && c.serviceId === null, JSON.stringify(c));
let m = await matchCertificate('SBS-W001', [SIG], { store, bookingLive, now });
check('it fits any visit', m.value === 100 && m.serviceId === null);

// Visit 1: a $60 visit takes $60.
const share1 = valueCovers(m.value, 60);
await reserve('SBS-W001', { store, idem: 'k1', bookingLive, now, amount: share1, value: 100 });
await attach('SBS-W001', 'B1', { store, idem: 'k1', now, amount: share1 }); live.add('B1');
check('the booking note takes $60 off', giftNoteLine({ cert: c, price: share1 }).includes('$60 off this visit') && giftNoteLine({ cert: c, price: share1 }).includes('[gift value 60]'));
c = await lookupCertificate('SBS-W001', { store, bookingLive, now });
check('$40 is left after the first visit', c.balance === 40 && c.status === 'valid', JSON.stringify(c));

// Visit 2: a $50 visit takes the last $40; the client pays $10.
m = await matchCertificate('SBS-W001', [SIG], { store, bookingLive, now });
const share2 = valueCovers(m.value, 50);
check('the second visit uses what is left', share2 === 40);
await reserve('SBS-W001', { store, idem: 'k2', bookingLive, now, amount: share2, value: 100 });
await attach('SBS-W001', 'B2', { store, idem: 'k2', now, amount: share2 }); live.add('B2');
c = await lookupCertificate('SBS-W001', { store, bookingLive, now });
check('then it is used up', c.status === 'spent' && c.balance === 0, JSON.stringify(c));
let refused = '';
try { await matchCertificate('SBS-W001', [SIG], { store, bookingLive, now }); } catch (e) { refused = e.message; }
check('a used-up certificate says so', refused.startsWith('That certificate has been used up'), refused);

// Visit 2 is cancelled: its $40 comes back.
await release('SBS-W001', { store, bookingId: 'B2' }); live.delete('B2');
c = await lookupCertificate('SBS-W001', { store, bookingLive, now });
check('a cancelled visit gives its share back', c.balance === 40 && c.status === 'valid', JSON.stringify(c));
// Sandy cancels visit 1 in Square without the website knowing: it stops counting.
live.delete('B1');
c = await lookupCertificate('SBS-W001', { store, bookingLive, now });
check('a visit cancelled in Square stops counting', c.balance === 100, JSON.stringify(c));

// Past its date it is expired, whatever is left.
c = await lookupCertificate('SBS-W001', { store, bookingLive, now: () => new Date('2028-12-16T15:00:00Z') });
check('expires after two years', c.status === 'expired');

console.log(bad ? `\n${bad} check(s) failed` : '\nall dollar-certificate checks pass');
process.exit(bad ? 1 : 0);
