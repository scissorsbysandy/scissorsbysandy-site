// Using a gift certificate when booking online: the number is checked against
// the visit, the covered service shows $0, the booking says so in Sandy's note,
// and the certificate can't be booked twice. Invented names and numbers.
process.env.SQUARE_ACCESS_TOKEN = 'test-token-not-real';
import {
  normalizeSerial, lookupCertificate, matchCertificate, reserve, attach, release, giftNoteLine, giftFromNote, valueCovers,
} from '../netlify/shared/redeem.mjs';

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
      if (o.onlyIfMatch && (!m.has(k) || m.get(k).e !== o.onlyIfMatch)) return { modified: false };
      m.set(k, { v: JSON.stringify(v), e: 'e' + (++n) }); return { modified: true };
    },
    async delete(k) { m.delete(k); },
    async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
  };
}

const EXEC = 'G4JZOME4BD7FALXANU2OTDGK', MAJ = 'HI56BUDBSE5WKJFY33OUZBVJ', SIG = 'ERJFFGMXRX3B4SW6ZAKSN3X5', EAR = 'RJAFT6KQBA6Z2BCO7M5ZGPOS';
async function soldOnline(store, serial, { serviceId = EXEC, serviceName = 'The Executive', validThrough = 'December 2, 2028', status = 'sent' } = {}) {
  const ref = 'GIFT-' + serial.replace(/\W/g, '').replace(/[01]/g, (d) => (d === '0' ? 'O' : 'I')).slice(-8).padStart(8, 'A');
  await store.setJSON(ref, { ref, status, serial, serviceId, serviceName, validThrough, to: 'Pat Example' });
  await store.setJSON('serial/' + serial, { ref });
  return ref;
}

// ---- the number as typed ----
check('typed numbers are tidied', normalizeSerial(' sbs w1 ') === 'SBS-W001' && normalizeSerial('SBS-W012') === 'SBS-W012'
  && normalizeSerial('w0007') === 'SBS-W007' && normalizeSerial('SBS-002') === 'SBS-002' && normalizeSerial('12') === 'SBS-012'
  && normalizeSerial('sbs-test-3') === 'SBS-TEST-003');
check('nonsense is not a number', normalizeSerial('') === '' && normalizeSerial('hello') === '' && normalizeSerial('SBS-W0') === '' && normalizeSerial('0') === '');

// ---- online certificates ----
{
  const store = memoryStore();
  await soldOnline(store, 'SBS-W001');
  const c = await lookupCertificate('sbs w1', { store });
  check('a paid online certificate is valid', c.status === 'valid' && c.kind === 'online' && c.serviceId === EXEC, JSON.stringify(c));
  check('an unknown online number is unknown', (await lookupCertificate('SBS-W999', { store })).status === 'unknown');
  // Sold before the index existed: found by looking through the purchases, then indexed.
  await soldOnline(store, 'SBS-W004'); store.m.delete('serial/SBS-W004');
  const old = await lookupCertificate('SBS-W004', { store });
  check('a certificate from before the index is still found', old.status === 'valid' && old.serial === 'SBS-W004', JSON.stringify(old));
  check('...and indexed for next time', store.m.has('serial/SBS-W004'));
  await soldOnline(store, 'SBS-W002', { status: 'pending' });
  check('an unpaid purchase is not a certificate', (await lookupCertificate('SBS-W002', { store })).status === 'unknown');
  await soldOnline(store, 'SBS-W003', { validThrough: 'January 5, 2025' });
  const ex = await lookupCertificate('SBS-W003', { store });
  check('an expired certificate says so', ex.status === 'expired');
  const e1 = await throwsWith(() => matchCertificate('SBS-W003', [EXEC], { store }));
  check('an expired certificate cannot be booked', e1 && e1.status === 400 && /expired/.test(e1.message));

  const m = await matchCertificate('SBS-W001', [SIG, EXEC], { store });
  check('the certificate matches its service in the visit', m.serviceId === EXEC);
  const e2 = await throwsWith(() => matchCertificate('SBS-W001', [SIG], { store }));
  check('a visit without its service is told what to add', e2 && e2.needs === EXEC && /The Executive/.test(e2.message));
}

// ---- printed certificates ----
{
  const store = memoryStore();
  const maj = await lookupCertificate('SBS-005', { store });
  check('a printed Majesty certificate', maj.status === 'valid' && maj.kind === 'printed' && maj.serviceId === MAJ);
  check('SBS-001 is The Executive', (await lookupCertificate('SBS-001', { store })).serviceId === EXEC);
  check('a printed number outside the batches is unknown', (await lookupCertificate('SBS-047', { store })).status === 'unknown'
    && (await lookupCertificate('SBS-000', { store })).status === 'unknown');
  const e = await throwsWith(() => matchCertificate('SBS-030', [SIG, EAR], { store }));
  check('an open printed certificate asks which service', e && Array.isArray(e.choose) && e.choose.length === 2);
  const m = await matchCertificate('SBS-030', [SIG, EAR], { store, chosen: EAR });
  check('...and takes the one chosen', m.serviceId === EAR);
  const e3 = await throwsWith(() => matchCertificate('SBS-030', [SIG], { store, chosen: EXEC }));
  check('...but only from the visit', e3 && e3.choose);
}

// ---- holding it for one booking ----
{
  const store = memoryStore();
  await soldOnline(store, 'SBS-W001');
  let live = new Set();
  const bookingLive = async (id) => live.has(id);
  await reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K1', bookingLive });
  const again = await throwsWith(() => reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K2', bookingLive }));
  check('a second booking cannot hold it while the first is being made', again && /already been used, or is booked/.test(again.message));
  check('the same booking request, retried, still can', !(await throwsWith(() => reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K1', bookingLive }))));
  await attach('SBS-W001', 'BK1', { store, serviceId: EXEC, idem: 'K1' }); live.add('BK1');
  check('once booked it shows as used to others', (await lookupCertificate('SBS-W001', { store, bookingLive })).status === 'used');
  check('...but not to its own booking', (await lookupCertificate('SBS-W001', { store, bookingLive, bookingId: 'BK1' })).status === 'valid');
  live.delete('BK1');   // Sandy cancelled it in Square
  check('a cancelled booking frees it without anyone touching it', (await lookupCertificate('SBS-W001', { store, bookingLive })).status === 'valid');
  check('...and it can be booked again', !(await throwsWith(() => reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K3', bookingLive }))));
  check('release only frees it for its holder', (await release('SBS-W001', { store, bookingId: 'BK1' })) === false
    && (await release('SBS-W001', { store, idem: 'K3' })) === true && !store.m.has('redeemed/SBS-W001'));

  // A request that died half way: its hold lapses after ten minutes.
  const t0 = Date.parse('2027-03-01T15:00:00Z');
  await reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K4', bookingLive, now: () => new Date(t0) });
  const soon = await throwsWith(() => reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K5', bookingLive, now: () => new Date(t0 + 5 * 60000) }));
  check('an unfinished booking holds it for a few minutes', !!soon);
  const later = await throwsWith(() => reserve('SBS-W001', { store, serviceId: EXEC, idem: 'K5', bookingLive, now: () => new Date(t0 + 11 * 60000) }));
  check('...then lets it go', !later);

  // Two people at the same moment: exactly one gets it.
  const s2 = memoryStore(); await soldOnline(s2, 'SBS-W009');
  const res = await Promise.allSettled([1, 2, 3, 4].map((i) => reserve('SBS-W009', { store: s2, serviceId: EXEC, idem: 'R' + i, bookingLive })));
  check('a race has one winner', res.filter((r) => r.status === 'fulfilled').length === 1, JSON.stringify(res.map((r) => r.status)));
}

// ---- the note on the booking ----
{
  const line = giftNoteLine({ cert: { serial: 'SBS-W001', kind: 'online' }, serviceId: EXEC, serviceName: 'The Executive', price: 60 });
  check('the note is plain for Sandy', line.startsWith("GIFT CERTIFICATE SBS-W001: covers The Executive ($60). Don't charge for it."), line);
  const back = giftFromNote('Booked on scissorsbysandy.com\n' + line + '\nPAID AHEAD $20 online.');
  check('the note reads back', back && back.serial === 'SBS-W001' && back.serviceId === EXEC && back.price === 60 && !back.printed, JSON.stringify(back));
  const pl = giftNoteLine({ cert: { serial: 'SBS-030', kind: 'printed' }, serviceId: EAR, serviceName: 'Ear Waxing', price: 20 });
  const pb = giftFromNote(pl);
  check('a printed one asks Sandy to check it', /check the number/.test(pl) && pb && pb.printed && pb.serviceId === EAR);
  check('no certificate, no gift', giftFromNote('Booked on scissorsbysandy.com') === null);
}

// ---- a printed certificate with a dollar amount written in: a balance ----
{
  const store = memoryStore();
  await store.setJSON('printed/SBS-022', { serial: 'SBS-022', serviceId: null, to: '', value: 100, loggedByHand: true });
  const c = await lookupCertificate('SBS-022', { store });
  check('a dollar certificate is recorded with its value and balance', c.status === 'valid' && c.recorded && c.value === 100 && c.balance === 100 && c.serviceId === null, JSON.stringify(c));
  const m = await matchCertificate('SBS-022', [SIG, EAR], { store });
  check('...needs no service picked', m.value === 100 && m.serviceId === null);
  const line = giftNoteLine({ cert: c, serviceId: null, serviceName: '', price: 50 });
  check('...and tells Sandy what this visit takes off', line === "GIFT CERTIFICATE SBS-022: $50 off this visit. From a $100 certificate; take it off the total and charge only the rest (a first responder discount comes off first). At checkout: Gift Certificate discount, and SBS-022 in the item's note. [gift value 50]", line);
  const back = giftFromNote('Booked on scissorsbysandy.com\n' + line);
  check('...which reads back as this visit’s share', back && back.serial === 'SBS-022' && back.value === 50 && back.serviceId === null, JSON.stringify(back));
  check('it pays at most the visit', valueCovers(100, 70) === 70 && valueCovers(100, 120) === 100);

  // $50 today, $50 next time
  const live = new Set(['BKA', 'BKB']);
  const bookingLive = async (id) => live.has(id);
  await reserve('SBS-022', { store, idem: 'A', bookingLive, amount: 50, value: 100 });
  await attach('SBS-022', 'BKA', { store, idem: 'A', amount: 50 });
  let left = await lookupCertificate('SBS-022', { store, bookingLive });
  check('after a $50 visit, $50 is left', left.status === 'valid' && left.balance === 50, JSON.stringify(left));
  check('...but its own visit still sees the whole $100', (await lookupCertificate('SBS-022', { store, bookingLive, bookingId: 'BKA' })).balance === 100);
  const tooMuch = await throwsWith(() => reserve('SBS-022', { store, idem: 'X', bookingLive, amount: 60, value: 100 }));
  check('a second visit can’t take more than is left', tooMuch && /used up/.test(tooMuch.message));
  await reserve('SBS-022', { store, idem: 'B', bookingLive, amount: 50, value: 100 });
  await attach('SBS-022', 'BKB', { store, idem: 'B', amount: 50 });
  left = await lookupCertificate('SBS-022', { store, bookingLive });
  check('after the second $50 it is used up', left.status === 'spent' && left.balance === 0, JSON.stringify(left));
  const e = await throwsWith(() => matchCertificate('SBS-022', [SIG], { store, bookingLive }));
  check('...and says so plainly', e && e.status === 400 && /used up/.test(e.message));
  live.delete('BKA');
  check('a cancelled visit gives its $50 back', (await lookupCertificate('SBS-022', { store, bookingLive })).balance === 50);
  check('release frees only its own visit’s share', (await release('SBS-022', { store, bookingId: 'BKB' })) === true
    && !(await store.get('redeemed/SBS-022')).uses.BKB && !!(await store.get('redeemed/SBS-022')).uses.BKA);
  const plain = await lookupCertificate('SBS-030', { store });
  check('other written-in certificates still ask which service', !plain.value && plain.serviceId === null);
}

// ---- through the booking and gift functions, against a pretend Square ----
{
  const store = memoryStore();
  globalThis.__SBS_TEST_GIFT_STORE__ = store;
  await soldOnline(store, 'SBS-W001');
  const DAY = 86400000;
  const future = new Date(Date.now() + 3 * DAY).toISOString();
  let bookings = {}, created = [], links = [], nextId = 1;
  global.fetch = async (url, opts = {}) => {
    const u = new URL(String(url)); const path = u.pathname; const method = (opts.method || 'GET').toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : {};
    const ok = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
    if (path === '/v2/bookings/availability/search') { const at = body?.query?.filter?.start_at_range?.start_at; return ok({ availabilities: at ? [{ start_at: at }] : [] }); }
    if (path === '/v2/locations') return ok({ locations: [{ id: 'LOC', status: 'ACTIVE', timezone: 'America/New_York' }] });
    if (path.includes('team-member-booking-profiles')) return ok({ team_member_booking_profiles: [{ team_member_id: 'TM', is_bookable: true }] });
    if (path.startsWith('/v2/catalog/object/')) {
      const id = decodeURIComponent(path.split('/').pop());
      const names = { [EXEC]: ['The Executive', 6000], [SIG]: ['The Signature', 5000], [EAR]: ['Ear Waxing', 2000] };
      const [name, amt] = names[id] || ['Other', 1000];
      return ok({ object: { type: 'ITEM_VARIATION', id, version: 9, item_variation_data: { item_id: 'I' + id, price_money: { amount: amt, currency: 'USD' }, service_duration: 2700000 } },
        related_objects: [{ type: 'ITEM', id: 'I' + id, item_data: { name, product_type: 'APPOINTMENTS_SERVICE' } }] });
    }
    if (method === 'POST' && path === '/v2/customers/search') return ok({ customers: [{ id: 'C1', given_name: 'Pat', family_name: 'Example', phone_number: '+17325550101' }] });
    if (path.startsWith('/v2/customers/C1/custom-attributes')) return ok({ custom_attribute: { value: 'pat@example.com' } });
    if (path.startsWith('/v2/customers/C1')) return ok({ customer: { id: 'C1', given_name: 'Pat', family_name: 'Example', phone_number: '+17325550101', version: 1 } });
    if (method === 'POST' && path === '/v2/bookings') {
      const b = { id: 'BK' + (nextId++), version: 0, status: 'ACCEPTED', ...body.booking }; bookings[b.id] = b; created.push(b);
      return ok({ booking: b });
    }
    const m = path.match(/^\/v2\/bookings\/(BK\d+)(\/cancel)?$/);
    if (m) {
      const b = bookings[m[1]];
      if (m[2]) { b.status = 'CANCELLED_BY_CUSTOMER'; return ok({ booking: b }); }
      if (method === 'PUT') { Object.assign(b, body.booking, { version: b.version + 1 }); return ok({ booking: b }); }
      return ok({ booking: b });
    }
    if (method === 'GET' && path === '/v2/bookings') return ok({ bookings: Object.values(bookings).filter((b) => b.status === 'ACCEPTED') });
    if (method === 'POST' && path === '/v2/orders/search') return ok({ orders: [] });
    if (method === 'POST' && path === '/v2/online-checkout/payment-links') { links.push(body); return ok({ payment_link: { id: 'PL', url: 'https://square.link/u/T' } }); }
    throw new Error('unmocked ' + method + ' ' + path);
  };
  const { default: handler } = await import('../netlify/functions/square.mjs');
  const call = async (b) => { const r = await handler(new Request('https://x/api/square', { method: 'POST', body: JSON.stringify(b) }), {}); return { status: r.status, body: await r.json() }; };
  const who = { firstName: 'Pat', lastName: 'Example', phone: '(732) 555-0101', email: 'pat@example.com' };

  const r1 = await call({ ...who, services: [SIG, EXEC], startAt: future, idempotencyKey: 'IDEM-1', giftCert: 'sbs w1', giftService: EXEC });
  check('booking with a certificate goes through', r1.status === 200 && r1.body.booking?.gift?.serial === 'SBS-W001', JSON.stringify(r1));
  const bk = created[0];
  check('Sandy’s note says what it covers', /Booked on scissorsbysandy\.com\nGIFT CERTIFICATE SBS-W001: covers The Executive \(\$60\)\. Don't charge for it\./.test(bk?.seller_note || ''), bk?.seller_note);
  check('the certificate is held for that booking', (await store.get('redeemed/SBS-W001'))?.bookingId === bk.id);

  const r2 = await call({ ...who, services: [EXEC], startAt: future, idempotencyKey: 'IDEM-2', giftCert: 'SBS-W001' });
  check('the same certificate cannot book a second visit', r2.status === 400 && /already been used, or is booked/.test(r2.body.error), JSON.stringify(r2));
  check('...and nothing was booked for it', created.length === 1);

  const r3 = await call({ ...who, services: [SIG], startAt: future, idempotencyKey: 'IDEM-3', giftCert: 'SBS-002' });
  check('a certificate for another service says what to add', r3.status === 400 && r3.body.needs === MAJ, JSON.stringify(r3));
  const r3b = await call({ ...who, services: [SIG], startAt: future, idempotencyKey: 'IDEM-3b', giftCert: 'SBS-W404' });
  check('an unknown number is refused plainly', r3b.status === 400 && /can't find that certificate/.test(r3b.body.error));

  const r4 = await call({ action: 'paylink', bookingId: bk.id, phone: who.phone });
  check('paying ahead leaves the covered service off the bill', r4.status === 200 && links.length === 1
    && JSON.stringify(links[0].order.line_items) === JSON.stringify([{ catalog_object_id: SIG, quantity: '1' }]), JSON.stringify(links[0]?.order?.line_items));

  const r5 = await call({ action: 'find', phone: who.phone, name: 'Pat Example' });
  check('finding the visit shows the certificate', r5.status === 200 && r5.body.bookings?.[0]?.gift?.serial === 'SBS-W001', JSON.stringify(r5.body).slice(0, 300));

  const r6 = await call({ action: 'reschedule', bookingId: bk.id, phone: who.phone, services: [SIG], startAt: future });
  check('moving it cannot drop the covered service', r6.status === 403 && /gift certificate for The Executive/.test(r6.body.error), JSON.stringify(r6));
  const r6b = await call({ action: 'reschedule', bookingId: bk.id, phone: who.phone, services: [SIG, EXEC], startAt: new Date(Date.parse(future) + 3600000).toISOString() });
  check('moving it with the service kept is fine', r6b.status === 200, JSON.stringify(r6b));
  check('...and the note stays', giftFromNote(bookings[bk.id].seller_note)?.serial === 'SBS-W001');

  const r7 = await call({ action: 'cancel', bookingId: bk.id, phone: who.phone });
  check('cancelling online frees the certificate', r7.status === 200 && !store.m.has('redeemed/SBS-W001'), JSON.stringify(r7));
  const r8 = await call({ ...who, services: [EXEC], startAt: future, idempotencyKey: 'IDEM-4', giftCert: 'SBS-W001' });
  check('...so it can be booked again', r8.status === 200 && r8.body.booking?.gift?.serial === 'SBS-W001');
  const solo = created[created.length - 1];
  const r9 = await call({ action: 'paylink', bookingId: solo.id, phone: who.phone });
  check('a visit fully covered has nothing to pay', r9.status === 200 && r9.body.covered === true && links.length === 1, JSON.stringify(r9));

  // A $100 certificate over two visits: $60 today, the other $40 next time.
  await store.setJSON('printed/SBS-022', { serial: 'SBS-022', serviceId: null, to: '', value: 100, loggedByHand: true });
  const v1 = await call({ ...who, services: [EXEC], startAt: future, idempotencyKey: 'IDEM-V1', giftCert: 'SBS-022' });
  check('a $60 visit takes $60 of the $100', v1.status === 200 && v1.body.booking?.gift?.value === 60 && v1.body.booking.gift.price === 60, JSON.stringify(v1));
  const vb1 = created[created.length - 1];
  check('...and Sandy’s note says $60 off', /GIFT CERTIFICATE SBS-022: \$60 off this visit\. From a \$100 certificate/.test(vb1?.seller_note || ''), vb1?.seller_note);
  const later = new Date(Date.parse(future) + 7 * 86400000).toISOString();
  const v2 = await call({ ...who, services: [SIG, EAR], startAt: later, idempotencyKey: 'IDEM-V2', giftCert: 'SBS-022' });
  check('the next $70 visit takes the $40 left', v2.status === 200 && v2.body.booking?.gift?.value === 40, JSON.stringify(v2));
  const vb2 = created[created.length - 1];
  const n0 = links.length;
  const v3 = await call({ action: 'paylink', bookingId: vb2.id, phone: who.phone });
  const pl = links[n0];
  check('paying ahead bills that visit less $40', v3.status === 200 && pl && pl.order.line_items.length === 2
    && pl.order.discounts?.[0]?.amount_money?.amount === 4000 && pl.order.discounts[0].scope === 'ORDER', JSON.stringify(pl?.order));
  const v4 = await call({ action: 'paylink', bookingId: vb1.id, phone: who.phone });
  check('...and the $60 visit has nothing to pay', v4.status === 200 && v4.body.covered === true && links.length === n0 + 1, JSON.stringify(v4));
  const v5 = await call({ ...who, services: [EAR], startAt: new Date(Date.parse(later) + 7 * 86400000).toISOString(), idempotencyKey: 'IDEM-V3', giftCert: 'SBS-022' });
  check('a third visit is told it is used up', v5.status === 400 && /used up/.test(v5.body.error), JSON.stringify(v5));
  const v6 = await call({ action: 'reschedule', bookingId: vb2.id, phone: who.phone, services: [SIG], startAt: later });
  check('its services can’t change online', v6.status === 403 && /gift certificate/.test(v6.body.error), JSON.stringify(v6));
  const v7 = await call({ action: 'reschedule', bookingId: vb2.id, phone: who.phone, services: [SIG, EAR], startAt: new Date(Date.parse(later) + 3600000).toISOString() });
  check('...but it can move to another time', v7.status === 200, JSON.stringify(v7));
  const v8 = await call({ action: 'find', phone: who.phone, name: 'Pat Example' });
  const fg = (v8.body.bookings || []).find((x) => x.id === vb2.id)?.gift;
  check('finding it shows what the certificate pays', fg && fg.value === 40 && fg.price === 40, JSON.stringify(fg));
  await call({ action: 'cancel', bookingId: vb1.id, phone: who.phone });
  const c7 = (await lookupCertificate('SBS-022', { store, bookingLive: async (id) => bookings[id]?.status === 'ACCEPTED' }));
  check('cancelling the $60 visit puts $60 back', c7.balance === 60, JSON.stringify(c7));
  await call({ action: 'cancel', bookingId: vb2.id, phone: who.phone });

  // The page's check
  const { default: gift } = await import('../netlify/functions/gift.mjs');
  const g = async (b) => { const r = await gift(new Request('https://deploy-preview-1--x.netlify.app/api/gift', { method: 'POST', body: JSON.stringify(b) }), { deploy: { context: 'deploy-preview' } }); return { status: r.status, body: await r.json() }; };
  await soldOnline(store, 'SBS-W005', { serviceId: SIG, serviceName: 'The Signature' });
  const c1 = await g({ action: 'check', serial: 'w5', services: [SIG, EAR] });
  check('the page can check a certificate', c1.status === 200 && c1.body.serial === 'SBS-W005' && c1.body.serviceId === SIG && c1.body.price === 50, JSON.stringify(c1));
  const c2 = await g({ action: 'check', serial: 'SBS-030', services: [SIG, EAR] });
  check('...and is asked which service for an open printed one', c2.status === 400 && c2.body.choose?.length === 2 && c2.body.serial === 'SBS-030', JSON.stringify(c2));
  const c3 = await g({ action: 'check', serial: 'SBS-030', services: [SIG, EAR], chosen: EAR });
  check('...then gets it', c3.status === 200 && c3.body.printed === true && c3.body.price === 20, JSON.stringify(c3));
  const c4 = await g({ action: 'check', serial: 'SBS-W001', services: [EXEC] });
  check('a certificate already booked is reported', c4.status === 400 && /already been used, or is booked/.test(c4.body.error), JSON.stringify(c4));
  const c6 = await g({ action: 'check', serial: 'SBS-022', services: [SIG, EAR] });
  check('the page is told a $100 certificate pays $70 of a $70 visit', c6.status === 200 && c6.body.value === 100 && c6.body.balance === 100 && c6.body.price === 70 && c6.body.serviceId === null, JSON.stringify(c6));
  const c5 = await g({ action: 'check', serial: 'SBS-W005', services: [] });
  check('no services, no check', c5.status === 400);
}

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
