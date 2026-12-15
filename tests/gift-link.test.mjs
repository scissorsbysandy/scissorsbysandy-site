// Certificates saved to a client: the first use (online or at the chair) saves
// the certificate to that client's Square profile; the booking page offers it
// to them only when phone and email both match; nobody else can book with it;
// Sandy can check it out without the number. Invented names and numbers.
process.env.SQUARE_ACCESS_TOKEN = 'test-token-not-real';
import { linkCertificate, ownerOf, clientCertificates, lookupCertificate } from '../netlify/shared/redeem.mjs';
import { recordUse, linkHeld, sweepShopSales } from '../netlify/shared/shopsales.mjs';

let bad = 0;
const check = (l, c, d = '') => { if (!c) { bad++; console.log(`FAIL  ${l}`); if (d) console.log('        ' + String(d).slice(0, 400)); } else console.log(`PASS  ${l}`); };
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
    async list(o = {}) { return { blobs: [...m.keys()].filter((k) => !o.prefix || k.startsWith(o.prefix)).map((key) => ({ key })) }; },
  };
}
const EXEC = 'G4JZOME4BD7FALXANU2OTDGK', SIG = 'ERJFFGMXRX3B4SW6ZAKSN3X5', FADE = '3HGRUTGNGEQEQMMRGLW7JYIK', GENT = 'GJZNO47N4FAIDXOYDBFGN46I';
async function soldOnline(store, serial, extra) {
  const ref = 'GIFT-' + serial.replace(/\W/g, '').replace(/[01]/g, (d) => (d === '0' ? 'O' : 'I')).slice(-8).padStart(8, 'A');
  await store.setJSON(ref, { ref, status: 'sent', serial, validThrough: 'December 2, 2028', to: 'Pat Example', ...extra });
  await store.setJSON('serial/' + serial, { ref });
}

// ---- 1. saving to a client ----
{
  const store = memoryStore();
  check('the first client a certificate is used by gets it', await linkCertificate('SBS-022', 'C1', { store }) === 'C1' && await ownerOf('SBS-022', store) === 'C1');
  check('a second client never takes it over', await linkCertificate('SBS-022', 'C2', { store }) === 'C1' && await ownerOf('SBS-022', store) === 'C1');
  check('...and it is not added to their list', (await clientCertificates('C2', store)).length === 0);
  await linkCertificate('SBS-W003', 'C1', { store }); await linkCertificate('SBS-022', 'C1', { store });
  check('a client’s certificates are listed oldest first, once each', (await clientCertificates('C1', store)).join() === 'SBS-022,SBS-W003');
}

// ---- 2. booking online, against a pretend Square ----
const store = memoryStore();
globalThis.__SBS_TEST_GIFT_STORE__ = store;
await soldOnline(store, 'SBS-W001', { value: 100, serviceId: null, serviceName: '$100 toward any service' });
await soldOnline(store, 'SBS-W002', { serviceId: EXEC, serviceName: 'The Executive' });
const CUST = {
  C1: { id: 'C1', given_name: 'Pat', family_name: 'Example', phone_number: '+17325550101', email: 'pat@example.com' },
  C2: { id: 'C2', given_name: 'Lee', family_name: 'Sample', phone_number: '+17325550202', email: 'lee@example.com' },
  C3: { id: 'C3', given_name: 'Kim', family_name: 'Example', phone_number: '+17325550101', email: 'kim@example.com' },
};
const future = new Date(Date.now() + 3 * 86400000).toISOString();
let bookings = {}, created = [], nextId = 1;
global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url)); const path = u.pathname; const method = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : {};
  const ok = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  if (path === '/v2/bookings/availability/search') { const at = body?.query?.filter?.start_at_range?.start_at; return ok({ availabilities: at ? [{ start_at: at }] : [] }); }
  if (path === '/v2/locations') return ok({ locations: [{ id: 'LOC', status: 'ACTIVE', timezone: 'America/New_York' }] });
  if (path.includes('team-member-booking-profiles')) return ok({ team_member_booking_profiles: [{ team_member_id: 'TM', is_bookable: true }] });
  if (path.startsWith('/v2/catalog/object/')) {
    const id = decodeURIComponent(path.split('/').pop());
    const names = { [EXEC]: ['The Executive', 6000], [SIG]: ['The Signature', 5000], [FADE]: ['The Fresh Fade', 5000] };
    const [name, amt] = names[id] || ['Other', 1000];
    return ok({ object: { type: 'ITEM_VARIATION', id, version: 9, item_variation_data: { item_id: 'I' + id, price_money: { amount: amt, currency: 'USD' }, service_duration: 2700000 } },
      related_objects: [{ type: 'ITEM', id: 'I' + id, item_data: { name, product_type: 'APPOINTMENTS_SERVICE' } }] });
  }
  if (path === '/v2/customers/custom-attribute-definitions') return ok({ custom_attribute_definitions: [{ key: 'app:notify_email' }] });
  if (method === 'POST' && path === '/v2/customers/search') {
    const e = body?.query?.filter?.phone_number?.exact;
    return ok({ customers: Object.values(CUST).filter((c) => c.phone_number === e).map(({ email, ...c }) => c) });
  }
  let m = path.match(/^\/v2\/customers\/(C\d)\/custom-attributes\//);
  if (m) return method === 'GET' ? ok({ custom_attribute: { value: CUST[m[1]].email } }) : ok({});
  m = path.match(/^\/v2\/customers\/(C\d)$/);
  if (m) { const { email, ...c } = CUST[m[1]]; return ok({ customer: { ...c, version: 1 } }); }
  if (method === 'POST' && path === '/v2/bookings') {
    const b = { id: 'BK' + (nextId++), version: 0, status: 'ACCEPTED', ...body.booking }; bookings[b.id] = b; created.push(b);
    return ok({ booking: b });
  }
  m = path.match(/^\/v2\/bookings\/(BK\d+)$/);
  if (m) return ok({ booking: bookings[m[1]] });
  throw new Error('unmocked ' + method + ' ' + path);
};
const { default: handler } = await import('../netlify/functions/square.mjs');
const call = async (b) => { const r = await handler(new Request('https://x/api/square', { method: 'POST', body: JSON.stringify(b) }), {}); return { status: r.status, body: await r.json() }; };
const pat = { firstName: 'Pat', lastName: 'Example', phone: '(732) 555-0101', email: 'pat@example.com' };
const lee = { firstName: 'Lee', lastName: 'Sample', phone: '732-555-0202', email: 'lee@example.com' };

let r = await call({ action: 'mygifts', phone: pat.phone, email: pat.email });
check('before any use, nothing is offered', r.status === 200 && r.body.gifts.length === 0, JSON.stringify(r));

r = await call({ ...pat, services: [FADE], startAt: future, idempotencyKey: 'K1', giftCert: 'W1' });
check('Pat books a Fresh Fade with the $100 certificate', r.status === 200 && r.body.booking?.gift?.price === 50, JSON.stringify(r));
check('...and it is now saved to Pat', await ownerOf('SBS-W001', store) === 'C1');

r = await call({ action: 'mygifts', phone: pat.phone, email: 'PAT@example.com ' });
check('Pat’s phone and email: the $50 left is offered', r.status === 200 && JSON.stringify(r.body.gifts) === JSON.stringify([{ serial: 'SBS-W001', balance: 50 }]), JSON.stringify(r.body));
r = await call({ action: 'mygifts', phone: pat.phone, email: 'someone@example.com' });
check('Pat’s phone with another email: nothing shown', r.body.gifts.length === 0, JSON.stringify(r.body));
r = await call({ action: 'mygifts', phone: pat.phone });
check('a phone number alone shows nothing', r.status === 200 && r.body.gifts.length === 0, JSON.stringify(r.body));
r = await call({ action: 'mygifts', phone: pat.phone, email: 'kim@example.com' });
check('Kim, on the same household phone, does not see Pat’s certificate', r.body.gifts.length === 0, JSON.stringify(r.body));

r = await call({ ...lee, services: [FADE], startAt: future, idempotencyKey: 'K2', giftCert: 'SBS-W001' });
check('Lee can’t book with Pat’s certificate', r.status === 400 && /saved to another client/.test(r.body.error), JSON.stringify(r));
check('...nothing was booked, and Pat’s balance is untouched', created.length === 1 && (await lookupCertificate('SBS-W001', { store })).balance === 50);

r = await call({ ...pat, services: [FADE], startAt: future, idempotencyKey: 'K3', giftCert: 'SBS-W001' });
check('Pat books again and uses the last $50', r.status === 200 && r.body.booking?.gift?.price === 50, JSON.stringify(r));
r = await call({ action: 'mygifts', phone: pat.phone, email: pat.email });
check('a spent certificate is no longer offered', r.body.gifts.length === 0, JSON.stringify(r.body));

r = await call({ ...pat, services: [FADE], startAt: future, idempotencyKey: 'K4' });
check('Pat can always book without using a certificate', r.status === 200 && !r.body.booking.gift && !/GIFT/.test(created.at(-1).seller_note), JSON.stringify(r));

// A service certificate: booked, then shown as used, then offered again once that booking is cancelled.
r = await call({ ...pat, services: [EXEC], startAt: future, idempotencyKey: 'K5', giftCert: 'W2' });
check('Pat books The Executive with a certificate for it', r.status === 200 && r.body.booking?.gift?.serial === 'SBS-W002', JSON.stringify(r));
r = await call({ action: 'mygifts', phone: pat.phone, email: pat.email });
check('while that visit stands it is not offered again', r.body.gifts.length === 0, JSON.stringify(r.body));
bookings[created.at(-1).id].status = 'CANCELLED_BY_CUSTOMER';
r = await call({ action: 'mygifts', phone: pat.phone, email: pat.email });
check('cancelled: it is offered again, with its service', JSON.stringify(r.body.gifts) === JSON.stringify([{ serial: 'SBS-W002', serviceId: EXEC, serviceName: 'The Executive' }]), JSON.stringify(r.body));

// ---- 3. at the chair ----
const giftDisc = (cents) => ({ uid: 'g', name: 'Gift Certificate', applied_money: { amount: cents } });
const frDisc = { uid: 'f', name: 'First Responder', applied_money: { amount: 500 } };
const sq = async (p) => { const res = await global.fetch('https://connect.squareup.com' + p); return res.json(); };
{
  const s2 = memoryStore();
  await s2.setJSON('printed/SBS-022', { serial: 'SBS-022', serviceId: null, value: 100 });
  let u = await recordUse({ id: 'O1', customer_id: 'C2', closed_at: '2026-12-20T16:00:00Z', discounts: [frDisc, giftDisc(4500)], line_items: [{ name: 'The Fresh Fade', note: '22' }] }, { square: sq, store: s2 });
  check('first use at the chair, number typed: taken off and saved to Lee', u.recorded && await ownerOf('SBS-022', s2) === 'C2' && (await lookupCertificate('22', { store: s2 })).balance === 55, JSON.stringify(u));
  u = await recordUse({ id: 'O2', customer_id: 'C2', closed_at: '2027-01-10T16:00:00Z', discounts: [giftDisc(3000)], line_items: [{ name: 'The Regiment' }] }, { square: sq, store: s2 });
  check('next visit, no number typed: Lee’s saved certificate is used', u.recorded && u.fromProfile && u.serial === 'SBS-022' && (await lookupCertificate('22', { store: s2 })).balance === 25, JSON.stringify(u));
  u = await recordUse({ id: 'O3', customer_id: 'C9', closed_at: '2027-01-11T16:00:00Z', discounts: [giftDisc(3000)], line_items: [{ name: 'x' }] }, { square: sq, store: s2 });
  check('no number and nothing saved to that client: nothing is taken off any certificate', !u.recorded && (await lookupCertificate('22', { store: s2 })).balance === 25, JSON.stringify(u));
  u = await recordUse({ id: 'O4', customer_id: 'C9', closed_at: '2027-01-12T16:00:00Z', discounts: [giftDisc(1000)], line_items: [{ note: 'SBS-022' }] }, { square: sq, store: s2 });
  check('Sandy types Lee’s number for someone else: she decides, it is taken off, still Lee’s', u.recorded && await ownerOf('SBS-022', s2) === 'C2' && (await lookupCertificate('22', { store: s2 })).balance === 15, JSON.stringify(u));
  // two saved: the oldest with something left
  await s2.setJSON('printed/SBS-024', { serial: 'SBS-024', serviceId: null, value: 50 });
  await linkCertificate('SBS-024', 'C2', { store: s2 });
  u = await recordUse({ id: 'O5', customer_id: 'C2', closed_at: '2027-01-20T16:00:00Z', discounts: [giftDisc(1500)], line_items: [{}] }, { square: sq, store: s2 });
  check('two saved: the oldest with money left is used first', u.serial === 'SBS-022' && (await lookupCertificate('22', { store: s2 })).status === 'spent', JSON.stringify(u));
  u = await recordUse({ id: 'O6', customer_id: 'C2', closed_at: '2027-01-27T16:00:00Z', discounts: [giftDisc(2000)], line_items: [{}] }, { square: sq, store: s2 });
  check('...then the next one', u.serial === 'SBS-024' && (await lookupCertificate('24', { store: s2 })).balance === 30, JSON.stringify(u));
}
{
  // booked online with a saved certificate, checked out without the number: the booking's share is replaced
  const s3 = memoryStore();
  await soldOnline(s3, 'SBS-W001', { value: 100, serviceId: null });
  await linkCertificate('SBS-W001', 'C1', { store: s3 });
  await soldOnline(s3, 'SBS-W005', { value: 40, serviceId: null });
  await linkCertificate('SBS-W005', 'C1', { store: s3 });
  bookings.BK90 = { id: 'BK90', status: 'ACCEPTED', start_at: '2027-02-01T16:00:00Z', customer_id: 'C1' };
  await s3.setJSON('redeemed/SBS-W005', { uses: { BK90: { amount: 40, at: '2027-01-25T12:00:00Z' } } });
  const u = await recordUse({ id: 'O7', customer_id: 'C1', closed_at: '2027-02-01T16:40:00Z', discounts: [frDisc, giftDisc(4000)], line_items: [{}] }, { square: sq, store: s3 });
  check('no number, but today’s booking held one of Pat’s two: that one is used', u.recorded && u.serial === 'SBS-W005' && u.replaces === 'BK90', JSON.stringify(u));
  check('...and the other is untouched', (await lookupCertificate('W1', { store: s3 })).balance === 100);
}
{
  // certificates booked before this change are saved to their booking's client
  const s4 = memoryStore();
  bookings.BK91 = { id: 'BK91', status: 'ACCEPTED', start_at: '2026-12-18T22:30:00Z', customer_id: 'C2' };
  bookings.BK92 = { id: 'BK92', status: 'CANCELLED_BY_SELLER', start_at: '2026-12-30T23:00:00Z', customer_id: 'C1' };
  await s4.setJSON('redeemed/SBS-023', { bookingId: 'BK91', serviceId: GENT });
  await s4.setJSON('redeemed/SBS-030', { bookingId: 'BK92', serviceId: SIG });
  const linked = await linkHeld({ square: sq, store: s4 });
  check('a certificate held by a live booking is saved to that client', linked.join() === 'SBS-023' && await ownerOf('SBS-023', s4) === 'C2', JSON.stringify(linked));
  check('one held only by a cancelled booking is not saved to anyone', !(await ownerOf('SBS-030', s4)));
  check('running it again changes nothing', (await linkHeld({ square: sq, store: s4 })).length === 0);
  // the sweep runs it too, and still reads checkouts
  const rep = await sweepShopSales({ square: async (p, o) => p === '/v2/orders/search' ? { orders: [] } : sq(p), store: s4, locationId: 'L', serviceName: async () => '' });
  check('the 10-minute sweep runs cleanly with it', Array.isArray(rep.linked) && Array.isArray(rep.used), JSON.stringify(rep));
}

console.log(bad ? `\n${bad} check(s) failed` : '\nall checks pass');
process.exit(bad ? 1 : 0);
