// Smart times end to end (15 Dec 2026): the booking page's list and the
// waitlist's list are the same smart times, and a time the page shows can
// still be booked (the at-booking check uses Square's full list).
process.env.SQUARE_ACCESS_TOKEN = 'test-token-not-real';
let open = [];
let calls = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  const method = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : {};
  calls.push({ method, path: u.pathname, body });
  const ok = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  if (u.pathname === '/v2/locations') return ok({ locations: [{ id: 'LOC', status: 'ACTIVE' }] });
  if (u.pathname.includes('team-member-booking-profiles'))
    return ok({ team_member_booking_profiles: [{ team_member_id: 'SANDY', is_bookable: true }] });
  if (u.pathname.startsWith('/v2/catalog/object/'))
    return ok({ object: { type: 'ITEM_VARIATION', id: u.pathname.split('/').pop(), version: 7 } });
  if (u.pathname === '/v2/bookings/availability/search') {
    const f = body.query.filter.start_at_range;
    return ok({ availabilities: open.filter(t => Date.parse(t) >= Date.parse(f.start_at) && Date.parse(t) < Date.parse(f.end_at)).map(start_at => ({ start_at })) });
  }
  if (u.pathname === '/v2/customers/search') return ok({ customers: [{ id: 'CUST', given_name: 'Pat', phone_number: '+17325550142' }] });
  if (u.pathname.startsWith('/v2/customers/') && u.pathname.includes('custom-attribute')) return ok({});
  if (method === 'GET' && u.pathname.startsWith('/v2/customers/'))
    return ok({ customer: { id: 'CUST', given_name: 'Pat', phone_number: '+17325550142' } });
  if (u.pathname === '/v2/bookings' && method === 'POST')
    return ok({ booking: { id: 'NEW', status: 'ACCEPTED', start_at: body.booking.start_at } });
  if (u.pathname.startsWith('/v2/customers')) return ok({});
  throw new Error('unmocked ' + method + ' ' + u.pathname);
};
const mod = await import('../netlify/functions/square.mjs');
const handler = mod.default;
let bad = 0;
const check = (l, c, d = '') => { if (!c) { bad++; console.log(`FAIL  ${l}`); if (d) console.log('        ' + d); } else console.log(`PASS  ${l}`); };
const at = (hm) => new Date(`2036-12-05T${hm}:00-05:00`).toISOString();
const hm = (xs) => xs.map(x => new Date(x).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })).join(' ');

// One free stretch, 4:30 to 6:15 starts (as on 15 Dec).
open = []; for (let t = Date.parse(at('16:30')); t <= Date.parse(at('18:15')); t += 900000) open.push(new Date(t).toISOString());
const GET = async () => { const r = await handler(new Request(`https://x/api/square?action=availability&services=SVC_A&from=${encodeURIComponent(at('00:00'))}&to=${encodeURIComponent(at('23:59'))}`)); return { status: r.status, body: await r.json() }; };
const g = await GET();
check('the page gets the smart times', g.status === 200 && hm(g.body.slots) === '4:30 PM 5:15 PM 5:30 PM 6:15 PM', hm(g.body.slots || []));

const w = await mod.offeredTimes(['SVC_A'], at('00:00'), at('23:59'));
check('the waitlist gets exactly the same times', JSON.stringify(w) === JSON.stringify(g.body.slots), hm(w));

const POST = async (o) => { calls = []; const r = await handler(new Request('https://x/api/square', { method: 'POST', body: JSON.stringify(o) })); return { status: r.status, body: await r.json(), calls }; };
const base = { services: ['SVC_A'], firstName: 'Pat', phone: '7325550142', email: 'pat@example.com' };
for (const t of g.body.slots) {
  const r = await POST({ ...base, startAt: t });
  check(`a shown time (${hm([t])}) can be booked`, r.status === 200 && r.calls.some(c => c.path === '/v2/bookings' && c.method === 'POST'), JSON.stringify(r.body));
}

console.log(bad ? `\n${bad} check(s) failed` : '\nall smart-time endpoint checks pass');
process.exit(bad ? 1 : 0);
