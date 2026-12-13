// Text blast list and batching, against pretend Square data and a pretend store.
import { recipients, nextBatch, progress, firstName, usPhone, sendingHours, lockedList, confirmSent, resolveUnsure, LEASE_MS } from '../netlify/shared/blast.mjs';

let bad = 0;
const check = (l, c, d = '') => { if (!c) { bad++; console.log(`FAIL  ${l}`); if (d) console.log('        ' + String(d).slice(0, 300)); } else console.log(`PASS  ${l}`); };

function memoryStore() {
  const m = new Map(); let n = 0;
  return {
    m,
    async get(k) { return m.has(k) ? m.get(k).v : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: JSON.parse(JSON.stringify(m.get(k).v)), etag: m.get(k).e } : null; },
    async setJSON(k, v, o = {}) {
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      if (o.onlyIfMatch && (!m.has(k) || m.get(k).e !== o.onlyIfMatch)) return { modified: false };
      m.set(k, { v: JSON.parse(JSON.stringify(v)), e: 'e' + (++n) }); return { modified: true };
    },
    async list({ prefix }) { return { blobs: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
  };
}

const blast = { id: 't', template: 'Hi {name}, it is Sandy.' };
const skips = { ids: ['SKIP'], phones: ['(732) 555-0177'] };
const customers = [
  { id: 'A', given_name: 'Anthony', family_name: 'Testa', phone_number: '+17325550101' },
  { id: 'B', given_name: 'jayden', family_name: 'testo', phone_number: '+17325550102' },
  { id: 'C', given_name: 'JOE', family_name: 'Sample', phone_number: '+17325550103' },
  { id: 'D1', given_name: 'Dan ', phone_number: '+17325550104' },
  { id: 'D2', given_name: 'Danny ', family_name: 'Example', phone_number: '+17325550104' },
  { id: 'SKIP', given_name: 'Owner', family_name: 'Self', phone_number: '+17325550105' },
  { id: 'M', given_name: 'Mr.', family_name: 'Smith', phone_number: '+17325550106' },
  { id: 'H1', given_name: 'Amy', family_name: 'C', phone_number: '+17325550177' },
  { id: 'NOPHONE', given_name: 'Ghost' },
  { id: 'BLANK', phone_number: '+17325550123' },
  { id: 'BOOKED', given_name: 'Brian', family_name: 'Doe', phone_number: '+17325550108' },
  { id: 'BOOKED2', given_name: 'Bri', phone_number: '+17325550108' },
  { id: 'CANC', given_name: 'Cesar', family_name: 'L', phone_number: '+17325550109' },
  { id: 'INTL', given_name: 'Lars', phone_number: '+447700900123' },
];
const bookings = [
  { customer_id: 'BOOKED', status: 'ACCEPTED' },
  { customer_id: 'CANC', status: 'CANCELLED_BY_CUSTOMER' },
];

const list = recipients({ customers, bookings, blast, skips });
const names = list.map(r => r.name);
check('names tidied: jayden -> Jayden, JOE -> Joe', names.includes('Jayden') && names.includes('Joe'), names);
check('one text per phone, the fuller record wins (Danny, not Dan)', names.includes('Danny') && !names.includes('Dan'), names);
check('hand-picked skips are left out', !names.includes('Owner'));
check('a title instead of a first name is left out', !list.some(r => r.id === 'M'));
check('a shared, unknown-owner number is left out', !list.some(r => r.phone === '+17325550177'));
check('no phone or no first name: left out', !list.some(r => r.id === 'NOPHONE' || r.id === 'BLANK'));
check('booked this month: left out, including another record on the same phone', !list.some(r => r.phone === '+17325550108'), JSON.stringify(list));
check('a cancelled booking does not count as booked', names.includes('Cesar'));
check('non-US numbers are left out', !names.includes('Lars'));
check('the text carries the first name', list.find(r => r.name === 'Anthony').text === 'Hi Anthony, it is Sandy.');
check('steady order by first name', JSON.stringify(names) === JSON.stringify([...names].sort((a, b) => a.localeCompare(b))), names);
check('firstName edge cases', firstName('  ') === null && firstName('McKay') === 'McKay' && firstName("o'neil") === "O'neil");
check('usPhone', usPhone('(732) 555-0144') === '+17325550144' && usPhone('17325550144') === '+17325550144' && usPhone('555') === null);

// Batches without confirming (first shortcut version): nobody twice.
{
const store = memoryStore();
const big = Array.from({ length: 95 }, (_, i) => ({ id: 'x' + i, phone: '+1732555' + String(1000 + i), name: 'N' + i, text: 't' }));
const b1 = await nextBatch({ list: big, store, blastId: 't', size: 40 });
const b2 = await nextBatch({ list: big, store, blastId: 't', size: 40 });
const b3 = await nextBatch({ list: big, store, blastId: 't', size: 40 });
const b4 = await nextBatch({ list: big, store, blastId: 't', size: 40 });
const all = [...b1.messages, ...b2.messages, ...b3.messages].map(m => m.phone);
check('three batches of 40/40/15 cover everyone', b1.messages.length === 40 && b2.messages.length === 40 && b3.messages.length === 15);
check('no number handed out twice', new Set(all).size === all.length && all.length === 95);
check('remaining counts down to zero', b1.remaining === 55 && b2.remaining === 15 && b3.remaining === 0, [b1.remaining, b2.remaining, b3.remaining]);
check('a fourth run hands out nothing', b4.messages.length === 0);
const p = await progress({ list: big, store, blastId: 't' });
check('progress reports sent and remaining', p.total === 95 && p.sent === 95 && p.remaining === 0, JSON.stringify(p));
}

// Marks from the first version (one blob per number) still count as sent.
{
const store = memoryStore();
await store.setJSON('t/sent/17325551000', { at: 'x' });
const list = [{ phone: '+17325551000', name: 'Old', text: 't' }, { phone: '+17325551001', name: 'New', text: 't' }];
const b = await nextBatch({ list, store, blastId: 't', confirm: true });
check('an old sent mark is respected', b.messages.length === 1 && b.messages[0].name === 'New', JSON.stringify(b));
}

// With confirming: a dropped connection loses nobody and texts nobody twice.
{
const store = memoryStore();
const list = Array.from({ length: 10 }, (_, i) => ({ id: 'y' + i, phone: '+1732556' + String(1000 + i), name: 'P' + i, text: 't' }));
const T0 = Date.parse('2026-12-13T17:30:00Z');
const b1 = await nextBatch({ list, store, blastId: 'c', size: 6, now: T0, confirm: true });
check('first batch hands out 6', b1.messages.length === 6);
// The phone sends and confirms the first 3, then the connection drops while sending the 4th.
for (const m of b1.messages.slice(0, 3)) await confirmSent({ phone: m.phone, store, blastId: 'c', now: T0 + 30000 });
const mid = await nextBatch({ list, store, blastId: 'c', size: 6, now: T0 + 60000, confirm: true });
check('while a batch is still out, its unconfirmed texts are not handed out again', mid.messages.every(m => !b1.messages.some(x => x.phone === m.phone)) && mid.messages.length === 4, JSON.stringify(mid.messages.map(m => m.name)));
for (const m of mid.messages) await confirmSent({ phone: m.phone, store, blastId: 'c', now: T0 + 90000 });
// An hour later, the next run.
const later = await nextBatch({ list, store, blastId: 'c', size: 6, now: T0 + LEASE_MS + 60000, confirm: true });
const names = later.messages.map(m => m.name);
check('texts after the cut-off point go back in line (5th and 6th)', JSON.stringify(names) === JSON.stringify(['P4', 'P5']), JSON.stringify(names));
const p = await progress({ list, store, blastId: 'c', now: T0 + LEASE_MS + 60000 });
check('the one being sent when it dropped is held for a person to check, not resent', p.unsure.length === 1 && p.unsure[0].name === 'P3', JSON.stringify(p));
for (const m of later.messages) await confirmSent({ phone: m.phone, store, blastId: 'c', now: T0 + LEASE_MS + 90000 });
await resolveUnsure({ phone: '+17325561003', went: false, store, blastId: 'c' });
const fin = await nextBatch({ list, store, blastId: 'c', size: 6, now: T0 + LEASE_MS + 120000, confirm: true });
check('after a check says it did not go out, it is sent once more', fin.messages.length === 1 && fin.messages[0].name === 'P3', JSON.stringify(fin.messages));
await confirmSent({ phone: fin.messages[0].phone, store, blastId: 'c' });
const end = await progress({ list, store, blastId: 'c', now: T0 + LEASE_MS + 180000 });
check('in the end everyone got exactly one', end.sent === 10 && end.remaining === 0 && end.unsure.length === 0 && end.outNow === 0, JSON.stringify(end));
const none = await nextBatch({ list, store, blastId: 'c', size: 6, now: T0 + 2 * LEASE_MS, confirm: true });
check('and nothing more is handed out', none.messages.length === 0);
}

// Sending hours, shop time (EST in December).
check('8:59 AM is too early', !sendingHours(Date.parse('2026-12-14T13:59:00Z')));
check('9:00 AM is fine', sendingHours(Date.parse('2026-12-14T14:00:00Z')));
check('7:59 PM is fine', sendingHours(Date.parse('2026-12-15T00:59:00Z')));
check('8:00 PM is too late', !sendingHours(Date.parse('2026-12-15T01:00:00Z')));

// The list locks: nobody joins later.
{
  const st = memoryStore();
  const day1 = [{ phone: '+17325550201', name: 'A', text: 't' }, { phone: '+17325550202', name: 'B', text: 't' }];
  const notLocked = await lockedList({ list: day1, store: st, blastId: 'L' });
  check('before locking, the fresh list is used', notLocked.length === 2);
  const l1 = await lockedList({ list: day1, store: st, blastId: 'L', lock: true });
  check('locking keeps today\'s people', l1.length === 2);
  // Next day: C's December appointment has passed and D is a new client; B has since booked.
  const day2 = [{ phone: '+17325550201', name: 'A', text: 't' }, { phone: '+17325550203', name: 'C', text: 't' }, { phone: '+17325550204', name: 'D', text: 't' }];
  const l2 = await lockedList({ list: day2, store: st, blastId: 'L', lock: true });
  check('people who become eligible later are never added', l2.length === 1 && l2[0].name === 'A', JSON.stringify(l2));
  check('someone who booked since drops off', !l2.some(r => r.name === 'B'));
}

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
