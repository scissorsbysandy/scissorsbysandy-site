// Smart times: the booking page never offers a time that strands a sliver
// too small to book (15 Dec 2026).
import { smartSlots } from '../netlify/functions/square.mjs';
let bad = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  ' + extra)); if (!ok) bad++; };
const at = (hm, d = '2026-12-15') => new Date(`${d}T${hm}:00-05:00`).toISOString();
const run = (from, to, d) => { const out = []; for (let t = Date.parse(at(from, d)); t <= Date.parse(at(to, d)); t += 900000) out.push(new Date(t).toISOString()); return out; };
const hm = (xs) => xs.map(x => new Date(x).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })).join(' ');

// 15 Dec as it was: a Signature (45 with cleanup) between a 4:25 finish and the
// 5:00 client. Square's times for the stretch 4:30..6:15 (closing 7:00).
let r = smartSlots(run('16:30', '18:15'));
check('right after the earlier client is offered', hm(r).startsWith('4:30 PM'), hm(r));
check('5:00, which stranded 30 minutes, is not offered', !hm(r).includes('5:00 PM'), hm(r));
check('a time that leaves 45 free before it is offered', hm(r).includes('5:15 PM'), hm(r));
check('the last time of the stretch is offered', hm(r).endsWith('6:15 PM'), hm(r));
check('nothing that leaves 15 or 30 minutes after', !/5:45 PM|6:00 PM/.test(hm(r)), hm(r));

// An empty day (10:00 to 7:00): the spread of times stays.
r = smartSlots(run('10:00', '18:15'));
check('empty day keeps most times', r.length >= 30, String(r.length));

// A stretch only just longer than the visit: both its times stay, so it never vanishes.
r = smartSlots(run('14:00', '14:15'));
check('short stretch keeps both times', r.length === 2, hm(r));
r = smartSlots(run('14:00', '14:00'));
check('one-time stretch is kept', r.length === 1);

// Two days and two stretches are handled separately.
r = smartSlots([...run('10:00', '10:30'), ...run('12:00', '13:00'), ...run('10:00', '10:30', '2026-12-16')]);
check('stretches split correctly', hm(r) === '10:00 AM 10:30 AM 12:00 PM 1:00 PM 10:00 AM 10:30 AM', hm(r));

// Order and duplicates.
r = smartSlots([at('10:30'), at('10:00'), at('10:15'), at('10:00')]);
check('sorted, no duplicates', hm(r) === '10:00 AM 10:30 AM', hm(r));
check('garbage is ignored', smartSlots(['nope', at('11:00')]).length === 1);

console.log(bad ? `\n${bad} check(s) failed` : '\nall smart-time checks pass');
process.exit(bad ? 1 : 0);
