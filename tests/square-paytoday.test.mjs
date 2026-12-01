// Pay for today's visit: once a visit has started, the client can pay for it
// from their phone, the same day, with a tip. Never twice: not if they already
// paid online, and not if Sandy already checked them out in the chair.
// Invented names and numbers throughout.
process.env.SQUARE_ACCESS_TOKEN = 'test-token-not-real';
process.env.SBS_ALERT_URL = 'https://alerts.example/hook';

const MIN = 60000, DAY = 86400000;
const tz = 'America/New_York';
const shopDate = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
// A visit that started a couple of minutes ago is "today" unless the test runs
// in the two minutes after midnight in New Jersey; skip rather than flake.
if (shopDate(Date.now()) !== shopDate(Date.now() - 3 * MIN)) { console.log('SKIP  too close to midnight at the shop'); process.exit(0); }

const startedToday = new Date(Date.now() - 2 * MIN).toISOString();
const yesterday = new Date(Date.now() - DAY - 2 * MIN).toISOString();
const future = new Date(Date.now() + 3 * DAY).toISOString();

let BOOKING, ORDERS, SHOP_ORDERS, LIST, calls, alerts;
function reset(start = startedToday) {
  BOOKING = { id: 'BK1', version: 4, status: 'ACCEPTED', customer_id: 'C1', start_at: start,
              seller_note: 'Booked on scissorsbysandy.com',
              appointment_segments: [{ service_variation_id: 'VAR_CUT', duration_minutes: 40 }] };
  ORDERS = []; SHOP_ORDERS = []; LIST = null; calls = []; alerts = [];
}
reset();

global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  const path = u.pathname;
  const method = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : {};
  const ok = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  if (u.host === 'alerts.example') { alerts.push(body); return ok({}); }
  calls.push({ method, path, body, query: Object.fromEntries(u.searchParams) });
  if (path === '/v2/locations') return ok({ locations: [{ id: 'LOC', status: 'ACTIVE', timezone: tz }] });
  if (path.includes('team-member-booking-profiles')) return ok({ team_member_booking_profiles: [{ team_member_id: 'TM', is_bookable: true }] });
  if (method === 'GET' && path === '/v2/bookings/BK1') return ok({ booking: { ...BOOKING } });
  if (method === 'PUT' && path === '/v2/bookings/BK1') {
    BOOKING = { ...BOOKING, ...body.booking, version: BOOKING.version + 1 };
    return ok({ booking: { ...BOOKING } });
  }
  if (method === 'GET' && path === '/v2/customers/C1')
    return ok({ customer: { id: 'C1', given_name: 'Pat', family_name: 'Example', phone_number: '+17325550101' } });
  if (method === 'POST' && path === '/v2/customers/search')
    return ok({ customers: [{ id: 'C1', given_name: 'Pat', family_name: 'Example', phone_number: '+17325550101' }] });
  if (method === 'GET' && path === '/v2/bookings') return ok({ bookings: LIST || [{ ...BOOKING }] });
  if (method === 'GET' && path.startsWith('/v2/customers/C1/custom-attributes')) return ok({});
  if (method === 'POST' && path === '/v2/orders/search')
    return ok({ orders: body?.query?.filter?.customer_filter ? SHOP_ORDERS : ORDERS });
  if (method === 'POST' && path === '/v2/online-checkout/payment-links')
    return ok({ payment_link: { id: 'PL1', url: 'https://square.link/u/TODAY', order_id: 'ORD1' } });
  throw new Error('unmocked ' + method + ' ' + path);
};

const handler = (await import('../netlify/functions/square.mjs')).default;
async function post(payload) {
  calls = []; alerts = [];
  const res = await handler(new Request('https://x/api/square', { method: 'POST', body: JSON.stringify(payload) }));
  return { status: res.status, body: await res.json() };
}
let bad = 0;
const check = (label, cond, detail = '') => {
  if (!cond) { bad++; console.log(`FAIL  ${label}`); if (detail) console.log('        ' + detail); }
  else console.log(`PASS  ${label}`);
};
const linkCall = () => calls.find(c => c.path === '/v2/online-checkout/payment-links');

/* ---- 1. a visit under way gets a checkout link for today ---- */
let r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0101' });
let link = linkCall();
check('a visit that has started gets a Square checkout link', r.status === 200 && r.body.url === 'https://square.link/u/TODAY', JSON.stringify(r.body));
check('it charges exactly the booked services', JSON.stringify(link?.body?.order?.line_items) === JSON.stringify([{ catalog_object_id: 'VAR_CUT', quantity: '1' }]));
check('tipping is on', link?.body?.checkout_options?.allow_tipping === true);
check('Square sends them back marked as today', /\/book\.html\?paid=BK1&today=1$/.test(link?.body?.checkout_options?.redirect_url || ''), link?.body?.checkout_options?.redirect_url);
check('the payment note says it is for today’s visit (the email workflow reads this)', /^Paid for today's visit for Pat Example/.test(link?.body?.payment_note || ''), link?.body?.payment_note);
const shopQ = calls.find(c => c.path === '/v2/orders/search' && c.body?.query?.filter?.customer_filter);
check('it first checks Sandy hasn’t already checked them out today', shopQ?.body?.query?.filter?.customer_filter?.customer_ids?.[0] === 'C1');
const since = shopQ?.body?.query?.filter?.date_time_filter?.created_at?.start_at;
check('“today” starts at midnight in New Jersey', since && shopDate(since) === shopDate(Date.now()) && shopDate(Date.parse(since) - 1000) !== shopDate(Date.now()), since);

/* ---- 2. the wrong phone number gets nothing ---- */
r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0199' });
check('someone else’s number cannot pay or see it', r.status === 403 && !linkCall(), JSON.stringify(r.body));

/* ---- 3. Sandy already checked them out in the chair ---- */
SHOP_ORDERS = [{ id: 'POS1', state: 'COMPLETED', tenders: [{ id: 'T1' }], total_money: { amount: 5000 } }];
r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0101' });
check('already paid in the chair: no link, told they’re checked out', r.status === 200 && r.body.paid === true && r.body.atShop === true && !linkCall(), JSON.stringify(r.body));
SHOP_ORDERS = [{ id: 'POS0', state: 'COMPLETED', tenders: [], total_money: { amount: 0 } }];
r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0101' });
check('an empty, unpaid order does not count as paid', !!linkCall() && !r.body.atShop);
SHOP_ORDERS = [];

/* ---- 4. they paid online, came back: PAID ONLINE + Sandy alerted ---- */
ORDERS = [{ id: 'ORD1', reference_id: 'BK1', created_at: new Date().toISOString(), tenders: [{ id: 'T1' }],
            net_amount_due_money: { amount: 0 }, total_money: { amount: 6000 }, total_tip_money: { amount: 1000 } }];
r = await post({ action: 'paid', bookingId: 'BK1' });
check('the payment is found', r.status === 200 && r.body.paid === true, JSON.stringify(r.body));
check('the booking note says PAID ONLINE for today’s visit, don’t charge', /PAID ONLINE \$50 \+ \$10 tip for today's visit\. Don't charge at checkout\./.test(BOOKING.seller_note), BOOKING.seller_note);
check('Sandy is alerted it was paid online', alerts[0]?.headline === 'Paid online' && /paid \$50 \+ \$10 tip for today's visit/.test(alerts[0]?.text || ''), JSON.stringify(alerts[0]));
r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0101' });
check('asking again after paying: no second link', r.body.paid === true && !linkCall(), JSON.stringify(r.body));
r = await post({ action: 'paid', bookingId: 'BK1' });
check('checking again does not alert Sandy twice', r.body.paid === true && alerts.length === 0);

/* ---- 5. a visit from an earlier day ---- */
reset(yesterday);
r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0101' });
check('yesterday’s visit cannot be paid here: call or text Sandy', r.status === 400 && /earlier day/.test(r.body.error) && !linkCall(), JSON.stringify(r.body));

/* ---- 6. pay ahead is unchanged ---- */
reset(future);
r = await post({ action: 'paylink', bookingId: 'BK1', phone: '(732) 555-0101' });
link = linkCall();
check('a future visit is still Pay Ahead', /^Paid ahead for Pat Example/.test(link?.body?.payment_note || '') && !/today=1/.test(link?.body?.checkout_options?.redirect_url));
check('pay ahead does not look for an in-chair checkout', !calls.some(c => c.body?.query?.filter?.customer_filter));
ORDERS = [{ id: 'ORD2', reference_id: 'BK1', created_at: new Date().toISOString(), tenders: [{ id: 'T1' }],
            net_amount_due_money: { amount: 0 }, total_money: { amount: 5000 }, total_tip_money: { amount: 0 } }];
r = await post({ action: 'paid', bookingId: 'BK1' });
check('paying ahead still writes PAID AHEAD', /PAID AHEAD \$50 online\./.test(BOOKING.seller_note) && alerts[0]?.headline === 'Paid ahead', BOOKING.seller_note);

/* ---- 7. finding it by phone and name ---- */
reset();
LIST = [{ ...BOOKING },
        { ...BOOKING, id: 'BK_OLD', start_at: yesterday },
        { ...BOOKING, id: 'BK_NEXT', start_at: future }];
r = await post({ action: 'find', phone: '7325550101', name: 'Pat Example' });
const ids = (r.body.bookings || []).map(b => b.id);
check('find shows the visit under way today', ids.includes('BK1') && r.body.bookings.find(b => b.id === 'BK1').started === true, JSON.stringify(r.body.bookings));
check('find never shows an earlier day', !ids.includes('BK_OLD'), JSON.stringify(ids));
check('upcoming visits still show, not started', r.body.bookings.find(b => b.id === 'BK_NEXT')?.started === false);
const listQ = calls.find(c => c.path === '/v2/bookings');
check('the calendar is read from midnight today', shopDate(listQ?.query?.start_at_min) === shopDate(Date.now()), listQ?.query?.start_at_min);
SHOP_ORDERS = [{ id: 'POS1', state: 'COMPLETED', tenders: [{ id: 'T1' }], total_money: { amount: 5000 } }];
r = await post({ action: 'find', phone: '7325550101', name: 'Pat Example' });
check('find says when Sandy already checked them out', r.body.bookings.find(b => b.id === 'BK1')?.paidAtShop === true && !r.body.bookings.find(b => b.id === 'BK_NEXT')?.paidAtShop);

console.log(bad ? `${bad} check(s) failed` : 'all checks pass');
process.exit(bad ? 1 : 0);
