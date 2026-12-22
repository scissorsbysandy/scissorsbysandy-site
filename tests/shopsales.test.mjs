// Gift certificates sold at the shop: Sandy rings up the "Gift Certificate" item
// in Square with the number in the note; the website then knows the certificate.
// Invented names, numbers and orders.
process.env.SQUARE_ACCESS_TOKEN = 'test-token-not-real';
import { readNote, recordOrder, sweepShopSales, logByHand, GIFT_FOR, GIFT_VALUE } from '../netlify/shared/shopsales.mjs';
import { lookupCertificate, matchCertificate, giftNoteLine } from '../netlify/shared/redeem.mjs';

let bad = 0;
const check = (l, c, d = '') => { if (!c) { bad++; console.log(`FAIL  ${l}`); if (d) console.log('        ' + String(d).slice(0, 300)); } else console.log(`PASS  ${l}`); };
const throwsWith = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
function memoryStore() {
  const m = new Map(); let n = 0;
  return {
    m,
    async get(k) { return m.has(k) ? JSON.parse(m.get(k).v) : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: JSON.parse(m.get(k).v), etag: m.get(k).e } : null; },
    async setJSON(k, v, o = {}) {
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      m.set(k, { v: JSON.stringify(v), e: 'e' + (++n) }); return { modified: true };
    },
    async delete(k) { m.delete(k); },
    async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
  };
}
const EXEC = 'G4JZOME4BD7FALXANU2OTDGK', MAJ = 'HI56BUDBSE5WKJFY33OUZBVJ', SIG = 'ERJFFGMXRX3B4SW6ZAKSN3X5', EAR = 'RJAFT6KQBA6Z2BCO7M5ZGPOS';
const GV = (svc) => Object.keys(GIFT_FOR).find((k) => GIFT_FOR[k] === svc);
const NAMES = { [EXEC]: 'The Executive', [MAJ]: 'The Majesty Hot Towel Straight-Razor Shave', [SIG]: 'The Signature', [EAR]: 'Ear Waxing' };
const serviceName = async (id) => NAMES[id] || '';

// ---- reading the note ----
let r = readNote('SBS-023 John Smith');
check('"SBS-023 John Smith"', r.serials.join() === 'SBS-023' && r.to === 'John Smith', JSON.stringify(r));
r = readNote('#23 - John Smith'); check('"#23 - John Smith"', r.serials.join() === 'SBS-023' && r.to === 'John Smith', JSON.stringify(r));
r = readNote('sbs 23, john'); check('"sbs 23, john"', r.serials.join() === 'SBS-023' && r.to === 'john', JSON.stringify(r));
r = readNote('23 Maria-José O\'Neil'); check('a bare number and an accented name', r.serials.join() === 'SBS-023' && r.to === "Maria-José O'Neil", JSON.stringify(r));
r = readNote('SBS-024 and SBS-025'); check('two numbers', r.serials.join() === 'SBS-024,SBS-025' && r.to === 'and', JSON.stringify(r));
r = readNote('For Dad, cert 99'); check('a number Sandy never printed is ignored', r.serials.length === 0 && r.to === 'Dad 99' || r.to === 'Dad', JSON.stringify(r));
r = readNote(''); check('an empty note', r.serials.length === 0 && r.to === '');

// ---- one order ----
const square = async (path) => { if (path.startsWith('/v2/payments/')) return { payment: { note: 'SBS-030 Pat Example' } }; throw new Error('unexpected ' + path); };
let store = memoryStore();
let out = await recordOrder({ id: 'ORD1', closed_at: '2026-12-05T15:00:00Z', line_items: [
  { catalog_object_id: GV(SIG), quantity: '1', note: 'SBS-023 John Smith', base_price_money: { amount: 5000 } },
  { catalog_object_id: 'SOMEHAIRCUT', quantity: '1' },
] }, { square, store, serviceName });
check('a blank certificate sold as The Signature is written down', out.serials.join() === 'SBS-023' && store.m.has('printed/SBS-023'));
let rec = await store.get('printed/SBS-023');
check('...with its service, recipient and sale', rec.serviceId === SIG && rec.serviceName === 'The Signature' && rec.to === 'John Smith' && rec.orderId === 'ORD1' && rec.price === 5000, JSON.stringify(rec));

out = await recordOrder({ id: 'ORD2', tenders: [{ id: 'PAY2' }], line_items: [{ catalog_object_id: GV(EAR), quantity: '1' }] }, { square, store, serviceName });
check('no note on the item: the payment note is read', out.serials.join() === 'SBS-030' && (await store.get('printed/SBS-030')).serviceId === EAR);

out = await recordOrder({ id: 'ORD3', line_items: [{ catalog_object_id: GV(SIG), quantity: '1', note: 'SBS-005 Lee' }] }, { square: async () => ({}), store, serviceName });
rec = await store.get('printed/SBS-005');
check('a pre-printed Majesty stays The Majesty even if rung up as another service', rec.serviceId === MAJ && rec.rungUpAs === SIG, JSON.stringify(rec));

out = await recordOrder({ id: 'ORD4', line_items: [{ catalog_object_id: GV(SIG), quantity: '1', note: 'for my brother' }] }, { square: async () => ({}), store, serviceName });
check('no number anywhere: nothing is written, and it is counted', out.serials.length === 0 && out.unnumbered === 1);

out = await recordOrder({ id: 'ORD5', line_items: [{ catalog_object_id: GV(SIG), quantity: '1', note: 'SBS-023 Someone Else' }] }, { square: async () => ({}), store, serviceName });
check('a number already on record is never overwritten', out.serials.length === 0 && (await store.get('printed/SBS-023')).to === 'John Smith');

out = await recordOrder({ id: 'ORD6', line_items: [{ catalog_object_id: GV(EXEC), quantity: '2', note: 'SBS-040 SBS-041' }] }, { square: async () => ({}), store, serviceName });
check('two of the same service on one line', out.serials.join() === 'SBS-040,SBS-041' && (await store.get('printed/SBS-041')).serviceId === EXEC);

// ---- booking with it ----
let c = await lookupCertificate('SBS-023', { store });
check('a recorded shop sale is known: service and no check needed', c.status === 'valid' && c.recorded && c.serviceId === SIG && c.serviceName === 'The Signature', JSON.stringify(c));
const m = await matchCertificate('SBS-023', [EXEC, SIG], { store });
check('it pays for its own service, no question asked', m.serviceId === SIG);
const e = await throwsWith(() => matchCertificate('SBS-023', [EXEC], { store }));
check('...and only that service', e && e.needs === SIG);
let line = giftNoteLine({ cert: c, serviceId: SIG, serviceName: 'The Signature', price: 50 });
check("Sandy's note no longer asks her to check it", !/check the number/.test(line) && /SBS-023/.test(line), line);
c = await lookupCertificate('SBS-024', { store });
line = giftNoteLine({ cert: c, serviceId: SIG, serviceName: 'The Signature', price: 50 });
check('one not on record still asks her to check', !c.recorded && c.serviceId === null && /check the number/.test(line));
c = await lookupCertificate('SBS-005', { store });
check('a recorded Majesty is still The Majesty', c.recorded && c.serviceId === MAJ && c.serviceName === 'The Majesty Hot Towel Straight-Razor Shave');

// ---- the sweep ----
store = memoryStore();
let calls = 0;
const sq = async (path, opts) => {
  if (path === '/v2/orders/search') {
    calls++;
    check('only completed sales of the last three days are asked for', opts.body.query.filter.state_filter.states[0] === 'COMPLETED'
      && Date.parse(opts.body.query.filter.date_time_filter.closed_at.start_at) === Date.parse('2026-12-07T12:00:00Z'));
    return { orders: [
      { id: 'A', closed_at: '2026-12-09T15:00:00Z', line_items: [{ catalog_object_id: GV(MAJ), quantity: '1', note: 'SBS-007 Chris' }] },
      { id: 'B', line_items: [{ catalog_object_id: 'SOMEHAIRCUT', quantity: '1', note: 'SBS-008' }] },
    ] };
  }
  return {};
};
const now = () => new Date('2026-12-10T12:00:00Z');
let rep = await sweepShopSales({ square: sq, store, locationId: 'LOC', now, serviceName });
check('the sweep records gift certificate sales only', rep.orders === 1 && rep.recorded.join() === 'SBS-007' && !store.m.has('printed/SBS-008'), JSON.stringify(rep));
rep = await sweepShopSales({ square: sq, store, locationId: 'LOC', now, serviceName });
check('an order is read once', rep.orders === 0 && calls === 2);

// ---- certificates logged by hand (sale rung up as the service) ----
check('the sweep writes the hand-logged list once', store.m.has('printed/SBS-002') && rep.byHand.length === 0);
store = memoryStore();
let hand = await logByHand({ store, serviceName });
let rec2 = await store.get('printed/SBS-002');
check('SBS-002 is on record as a Majesty, by number, no name', hand.join() === 'SBS-002,SBS-003,SBS-023,SBS-022,SBS-024,SBS-025,SBS-026' && rec2.serviceId === MAJ && rec2.to === '' && rec2.loggedByHand === true, JSON.stringify(rec2));
const rec3 = await store.get('printed/SBS-003'), rec23 = await store.get('printed/SBS-023');
check('SBS-003 is on record as a Majesty, no name, payment unknown', rec3.serviceId === MAJ && rec3.to === '' && rec3.price === null && rec3.orderId === null, JSON.stringify(rec3));
const rec25 = await store.get('printed/SBS-025');
check('SBS-025 is on record as The Diplomat, tied to its Square sale', rec25.serviceId === 'KT26RM2NE7CHNEZ6YSCPEAG3' && !rec25.value && rec25.orderId === 'ZClIdDl3AwgUiSqDfUYg6E7L1RbZY', JSON.stringify(rec25));
const rec26 = await store.get('printed/SBS-026');
check('SBS-026 is on record as a $100 balance', rec26.serviceId === null && rec26.value === 100 && rec26.orderId === 'LhCRde4BX0VQeYr7bCeVrv8rJAaZY', JSON.stringify(rec26));
const rec24 = await store.get('printed/SBS-024');
check('SBS-024 is on record as a $200 balance, no service, no name', rec24.serviceId === null && rec24.value === 200 && rec24.to === '' && rec24.loggedByHand === true, JSON.stringify(rec24));
check('SBS-023 is on record as The Gentleman, no name', rec23.serviceId === 'GJZNO47N4FAIDXOYDBFGN46I' && rec23.to === '' && rec23.loggedByHand === true, JSON.stringify(rec23));
hand = await logByHand({ store, serviceName });
check('logging by hand never writes twice', hand.length === 0);
store = memoryStore();
await store.setJSON('printed/SBS-002', { serial: 'SBS-002', serviceId: MAJ, to: 'From a real sale' });
hand = await logByHand({ store, serviceName });
check('a sale already on record is left alone', hand.join() === 'SBS-003,SBS-023,SBS-022,SBS-024,SBS-025,SBS-026' && (await store.get('printed/SBS-002')).to === 'From a real sale');
hand = await logByHand({ store: memoryStore(), serviceName, list: [{ serial: 'SBS-999', soldAt: 'x' }] });
check('a number Sandy never printed is skipped', hand.length === 0);
const s2 = memoryStore(); await logByHand({ store: s2, serviceName });
c = await lookupCertificate('SBS-002', { store: s2 });
line = giftNoteLine({ cert: c, serviceId: MAJ, serviceName: 'The Majesty Hot Towel Straight-Razor Shave', price: 75 });
check('booking with SBS-002 shows it as recorded', c.recorded && c.serviceId === MAJ && !/check the number/.test(line), line);
c = await lookupCertificate('SBS-023', { store: s2 });
line = giftNoteLine({ cert: c, serviceId: c.serviceId, serviceName: c.serviceName, price: 80 });
check('booking with SBS-023 covers The Gentleman, no check needed', c.recorded && c.serviceId === 'GJZNO47N4FAIDXOYDBFGN46I' && !/check the number/.test(line), line);
c = await lookupCertificate('SBS-022', { store: s2 });
check('SBS-022 is on record as $100 off the visit, no name', c.recorded && c.value === 100 && c.serviceId === null && !(await s2.get('printed/SBS-022')).to, JSON.stringify(c));

// ---- sold for a dollar amount (Dollar Amount choice, 18 Dec 2026) ----
{
  const st = memoryStore();
  let o = await recordOrder({ id: 'ORDV1', closed_at: '2026-12-19T15:00:00Z', line_items: [
    { catalog_object_id: GIFT_VALUE, quantity: '1', note: 'SBS-042 Sam Example', base_price_money: { amount: 15000 } },
  ] }, { square: async () => ({}), store: st, serviceName });
  const rv = await st.get('printed/SBS-042');
  check('a Dollar Amount sale is written down as a $150 balance with no service', o.serials.join() === 'SBS-042' && rv.serviceId === null && rv.value === 150 && rv.to === 'Sam Example' && rv.price === 15000, JSON.stringify(rv));
  let cv = await lookupCertificate('SBS-042', { store: st });
  check('...and booking with it offers $150 off, no check needed', cv.status === 'valid' && cv.recorded && cv.value === 150 && cv.balance === 150 && cv.serviceId === null, JSON.stringify(cv));
  o = await recordOrder({ id: 'ORDV2', line_items: [
    { catalog_object_id: GIFT_VALUE, quantity: '2', note: 'SBS-043 SBS-044', base_price_money: { amount: 5000 } },
  ] }, { square: async () => ({}), store: st, serviceName });
  check('two $50 certificates on one line are each $50', o.serials.join() === 'SBS-043,SBS-044' && (await st.get('printed/SBS-043')).value === 50 && (await st.get('printed/SBS-044')).value === 50);
  o = await recordOrder({ id: 'ORDV3', line_items: [
    { catalog_object_id: GIFT_VALUE, quantity: '1', note: 'SBS-007', base_price_money: { amount: 7500 } },
  ] }, { square: async () => ({}), store: st, serviceName });
  const r7 = await st.get('printed/SBS-007');
  check('a pre-printed Majesty rung up as a dollar amount stays The Majesty', r7.serviceId === MAJ && !r7.value && r7.rungUpAs === 'dollar amount', JSON.stringify(r7));
  o = await recordOrder({ id: 'ORDV4', line_items: [{ catalog_object_id: GIFT_VALUE, quantity: '1', note: 'for my brother', base_price_money: { amount: 10000 } }] }, { square: async () => ({}), store: st, serviceName });
  check('a Dollar Amount sale with no number is counted, nothing written', o.serials.length === 0 && o.unnumbered === 1);
  o = await recordOrder({ id: 'ORDV5', line_items: [{ catalog_object_id: GIFT_VALUE, quantity: '1', note: 'SBS-045', base_price_money: { amount: 0 } }] }, { square: async () => ({}), store: st, serviceName });
  check('a $0 Dollar Amount sale is not written as a certificate', o.serials.length === 0 && !(await st.get('printed/SBS-045')));
  const sq = async (path) => {
    if (path === '/v2/orders/search') return { orders: [{ id: 'ORDV6', state: 'COMPLETED', closed_at: '2026-12-19T16:00:00Z', line_items: [{ catalog_object_id: GIFT_VALUE, quantity: '1', note: 'SBS-046 Jo', base_price_money: { amount: 20000 } }] }] };
    return {};
  };
  const rep = await sweepShopSales({ square: sq, store: st, locationId: 'L', serviceName, now: () => new Date('2026-12-19T17:00:00Z') });
  check('the 10-minute sweep picks up a Dollar Amount sale', rep.recorded.includes('SBS-046') && (await st.get('printed/SBS-046')).value === 200, JSON.stringify(rep));
}

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
