// Buying a gift certificate online, against a pretend Square, store and mailbox.
import { createGift, settle, sweepGifts, readOrder, isRef, newRef, validThroughFrom, nextSerial } from '../netlify/shared/gift.mjs';
import { renderCertificate, certificatePdf, CERT_TEXT } from '../netlify/shared/certificate.mjs';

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

const MAJESTY = 'HI56BUDBSE5WKJFY33OUZBVJ';
let paid = false, linkBody = null;
const square = async (path, opts = {}) => {
  if (path.startsWith('/v2/catalog/object/HI56')) return {
    object: { type: 'ITEM_VARIATION', id: MAJESTY, item_variation_data: { item_id: 'ITEM1', price_money: { amount: 7500, currency: 'USD' } } },
    related_objects: [{ type: 'ITEM', id: 'ITEM1', item_data: { name: 'The Majesty Hot Towel Straight-Razor Shave', product_type: 'APPOINTMENTS_SERVICE' } }],
  };
  if (path.startsWith('/v2/catalog/object/')) throw Object.assign(new Error('NOT_FOUND'), { status: 404 });
  if (path === '/v2/online-checkout/payment-links') { linkBody = opts.body; return { payment_link: { id: 'PL1', order_id: 'ORD1', url: 'https://square.link/u/abc' } }; }
  if (path === '/v2/orders/ORD1') return { order: paid
    ? { id: 'ORD1', tenders: [{ id: 'T' }], net_amount_due_money: { amount: 0 }, total_money: { amount: 7500 }, updated_at: '2026-12-03T01:00:00Z' }
    : { id: 'ORD1', tenders: [], net_amount_due_money: { amount: 7500 } } };
  throw new Error('unexpected ' + path);
};
const setup = async () => ({ locationId: 'LOC' });
let mails = [];
const mail = async (m) => { mails.push(m); };
const BUY = { service: MAJESTY, to: 'Dad', firstName: 'Jane', lastName: 'Doe', email: 'Jane@Example.com ', phone: '(732) 555-0144', message: 'For his birthday', price: 1 };

/* ---- checking what was typed ---- */
const why = (b) => { try { readOrder(b); return ''; } catch (e) { return e.status + ' ' + e.message; } };
check('needs a service', why({ ...BUY, service: '' }).startsWith('400 Please choose'));
check('needs the name for the certificate', why({ ...BUY, to: ' ' }).startsWith('400 Please add the name'));
check('needs the buyer name', why({ ...BUY, firstName: '' }).startsWith('400 Please add your name'));
check('needs a real email', why({ ...BUY, email: 'jane@' }).startsWith('400 Please check your email'));
check('phone is optional', why({ ...BUY, phone: '' }) === '');
check('references look right', isRef(newRef()) && !isRef('GIFT-12345678') && !isRef('GIFT-abc'));

/* ---- buying ---- */
const store = memoryStore();
const r = await createGift(BUY, { square, setup, store, site: 'https://scissorsbysandy.com' });
check('returns Square checkout page', r.url === 'https://square.link/u/abc' && isRef(r.ref), JSON.stringify(r));
const li = linkBody?.order?.line_items?.[0];
check('charges the price from Square, never from the page', li?.base_price_money?.amount === 7500, JSON.stringify(li));
check('the sale reads as a gift certificate', li?.name === 'Gift certificate: The Majesty Hot Towel Straight-Razor Shave' && li?.note === 'For Dad');
check('order carries the reference', linkBody.order.reference_id === r.ref);
check('no tip on a gift certificate', linkBody.checkout_options.allow_tipping === false);
check('comes back to the gift page', linkBody.checkout_options.redirect_url === `https://scissorsbysandy.com/gift-certificates/?bought=${r.ref}`);
check('receipt goes to the buyer', linkBody.pre_populated_data.buyer_email === 'jane@example.com' && linkBody.pre_populated_data.buyer_phone_number === '+17325550144');
check('purchase is remembered', (await store.get(r.ref))?.status === 'pending');

let refused = '';
try { await createGift({ ...BUY, service: 'NOTAREALSERVICE1' }, { square, setup, store, site: 'x' }); } catch (e) { refused = e.status + ' ' + e.message; }
check('an unknown service is refused politely', refused.startsWith("400 That service isn't on my menu"), refused);

/* ---- settling ---- */
let s1 = await settle(r.ref, { square, store, mail });
check('not paid yet: nothing sent', s1.paid === false && mails.length === 0);
paid = true;
const [a, b] = await Promise.all([settle(r.ref, { square, store, mail }), settle(r.ref, { square, store, mail })]);
check('paid: page sees it', a.paid && b.paid && a.service === 'The Majesty Hot Towel Straight-Razor Shave' && a.to === 'Dad');
check('emails go exactly once, even when page and sweep race', mails.length === 1, mails.length);
check('the email has what Sandy needs', mails[0]?.kind === 'gift' && mails[0].gift.email === 'jane@example.com' && mails[0].gift.paidAmount === 7500 && mails[0].gift.message === 'For his birthday');
check('the page never gets the email or phone back', !('email' in a) && !('phone' in a));
const g = mails[0]?.gift || {};
check('the certificate is numbered from SBS-W001', g.serial === 'SBS-W001' && a.serial === 'SBS-W001', g.serial);
check('valid two years from the purchase', g.validThrough === 'December 2, 2028', g.validThrough);
check('the email attaches the certificate, png and pdf, behind a secret key',
  /\/api\/gift-cert\?ref=GIFT-[A-Z2-9]{8}&k=[0-9a-f]{32}&f=png$/.test(g.certPng || '') && g.certPdf === g.certPng.replace('f=png', 'f=pdf'), g.certPng);
await settle(r.ref, { square, store, mail });
check('asking again sends nothing more', mails.length === 1);

/* ---- a failed email is retried, not lost ---- */
const store2 = memoryStore(); paid = false; mails = [];
const r2 = await createGift(BUY, { square, setup, store: store2, site: 'https://scissorsbysandy.com' });
paid = true;
let threw = false;
try { await settle(r2.ref, { square, store: store2, mail: async () => { throw new Error('zapier down'); } }); } catch { threw = true; }
check('email failure surfaces', threw);
const firstTry = await store2.get(r2.ref);
const rep = await sweepGifts({ square, store: store2, mail });
check('the sweep sends it on the next pass', rep.sent.includes(r2.ref) && mails.length === 1, JSON.stringify(rep));
check('a retry keeps the same certificate number', firstTry.serial && mails[0].gift.serial === firstTry.serial, firstTry.serial);

/* ---- abandoned checkouts are forgotten ---- */
const store3 = memoryStore(); paid = false;
const r3 = await createGift(BUY, { square, setup, store: store3, site: 'https://scissorsbysandy.com', now: () => new Date('2026-12-01T00:00:00Z') });
const rep3 = await sweepGifts({ square, store: store3, mail, now: () => new Date('2026-12-05T00:00:00Z') });
check('an unpaid checkout older than 3 days is dropped', rep3.forgotten === 1 && !(await store3.get(r3.ref)));

/* ---- numbering under a race ---- */
const store4 = memoryStore();
const nums = await Promise.all([1, 2, 3, 4, 5].map(() => nextSerial(store4)));
check('five at once get five different numbers', new Set(nums).size === 5, nums.join(','));
check('dates round the shop day, not UTC', validThroughFrom('2026-12-03T03:30:00Z') === 'December 2, 2028');

/* ---- the certificate itself ---- */
for (const name of Object.keys(CERT_TEXT)) {
  let ok = true;
  try { await renderCertificate({ serviceName: name, to: 'Christopher Montgomery-Alvarez', serial: 'SBS-W123', validThrough: 'September 30, 2028' }); } catch (e) { ok = false; console.log(e.message); }
  check(`certificate draws for ${name}, longest name and date`, ok);
}
const png = await renderCertificate({ serviceName: 'The Majesty Hot Towel Straight-Razor Shave', to: 'Dad', serial: 'SBS-W001', validThrough: 'December 2, 2028' });
check('certificate is the approved size, 1933 x 1195', png.readUInt32BE(16) === 1933 && png.readUInt32BE(20) === 1195);
const pdf = await certificatePdf(png);
const { PDFDocument } = await import('pdf-lib');
const sz = (await PDFDocument.load(pdf)).getPage(0).getSize();
check('pdf prints at the true trim size, 6.44 x 3.98 in', Math.abs(sz.width / 72 - 6.443) < 0.01 && Math.abs(sz.height / 72 - 3.983) < 0.01, JSON.stringify(sz));

if (bad) { console.log(`\n${bad} FAILED`); process.exit(1); }
console.log('\nall gift tests passed');
