/**
 * Gift certificates, bought on the website.
 *
 *   POST /api/gift {action:'buy', service | amount (whole dollars), to, firstName, lastName, email, phone, message}
 *        -> { url }        Square's checkout page; the gift page sends the buyer there
 *   POST /api/gift {action:'status', ref}
 *        -> { paid, service, to, firstName }   the page asks this when the buyer comes back
 *   POST /api/gift {action:'check', serial, services, chosen}
 *        -> { serial, serviceId, serviceName, price, printed }   booking: can this certificate pay?
 *           A dollar certificate: { serial, serviceId: null, value (face), balance (left), price: what it pays of these services, printed }
 *           A 400 says why not, with `needs` (the service it is for) or `choose`
 *           (the client says which service, for a printed one with it written in).
 *
 * The logic is in ../shared/gift.mjs. Emails go through the same Zapier workflow
 * as the waitlist (kind: 'gift'): on a preview every email goes to the test inbox,
 * marked [TEST], and previews keep their purchases in a store of their own.
 * Square checkout is real on a preview too, so a test purchase is a real charge:
 * use action 'test-paid' on a preview to try the emails without paying.
 */
import { getStore } from '@netlify/blobs';
import { square, setup, bookingLive } from './square.mjs';
import { mailer } from './waitlist.mjs';
import { createGift, settle, isRef, catalogService } from '../shared/gift.mjs';
import { matchCertificate, valueCovers } from '../shared/redeem.mjs';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});
const TEST_INBOX = 'luis.mordan@gmail.com';
const LIVE = 'https://scissorsbysandy.com';

export function giftStore(context) {
  if (globalThis.__SBS_TEST_GIFT_STORE__) return globalThis.__SBS_TEST_GIFT_STORE__;   // tests only
  const live = context?.deploy?.context === 'production';
  return getStore({ name: live ? 'gifts' : 'gifts-preview', consistency: 'strong' });
}

/** Where Square sends the buyer back: this site, if it is the live site or one of its previews. */
function siteFor(request, live) {
  if (live) return LIVE;
  const o = new URL(request.url).origin;
  return /^https:\/\/[a-z0-9-]+--[a-z0-9-]+\.netlify\.app$/.test(o) ? o : LIVE;
}

export default async (request, context) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Bad request' }); }
  if (body.website) return json(200, { ok: true });          // the hidden field: a bot

  const live = context?.deploy?.context === 'production';
  const store = giftStore(context);
  const site = siteFor(request, live);
  const mail = live ? mailer() : mailer({ site, testTo: TEST_INBOX });
  // Preview certificates are numbered SBS-TEST-001..., so a test can never be mistaken for a real one.
  const serialPrefix = live ? 'SBS-W' : 'SBS-TEST-';

  try {
    if (body.action === 'buy') {
      return json(200, await createGift(body, { square, setup, store, site }));
    }
    if (body.action === 'status') {
      if (!isRef(body.ref)) return json(400, { error: 'Unknown purchase' });
      return json(200, await settle(body.ref, { square, store, mail, serialPrefix }));
    }
    if (body.action === 'check') {
      const services = (Array.isArray(body.services) ? body.services : []).map(String).filter((x) => /^[A-Z0-9]{8,40}$/.test(x));
      if (!services.length) return json(400, { error: 'Choose your services first' });
      try {
        const { cert, serviceId, value } = await matchCertificate(body.serial, services, { store, chosen: body.chosen, bookingLive });
        if (value) {
          let total = 0;
          for (const id of services) total += (await catalogService(square, id)).price.amount / 100;
          return json(200, { serial: cert.serial, serviceId: null, serviceName: '', value: cert.value, balance: value, price: valueCovers(value, total), printed: cert.kind === 'printed' });
        }
        const svc = await catalogService(square, serviceId);
        return json(200, { serial: cert.serial, serviceId, serviceName: svc.name, price: svc.price.amount / 100, printed: cert.kind === 'printed' });
      } catch (err) {
        if (err.status !== 400) throw err;
        return json(400, { error: err.message, ...(err.needs ? { needs: err.needs } : {}), ...(err.choose ? { choose: err.choose } : {}),
          ...(err.cert?.serial ? { serial: err.cert.serial } : {}) });
      }
    }
    // Preview only: treat a purchase as paid, to try the emails without a charge.
    if (body.action === 'test-paid' && !live && isRef(body.ref)) {
      const paidSquare = async (path, opts) => path.startsWith('/v2/orders/')
        ? { order: { tenders: [{ id: 'TEST' }], net_amount_due_money: { amount: 0 }, updated_at: new Date().toISOString() } }
        : square(path, opts);
      return json(200, await settle(body.ref, { square: paidSquare, store, mail, serialPrefix }));
    }
    return json(400, { error: 'Unknown action' });
  } catch (err) {
    console.error('gift failed:', err.message, err.squareErrors || '');
    const status = err.status === 400 ? 400 : 502;
    return json(status, {
      error: status === 400 ? err.message
        : body.action === 'check'
          ? "I couldn't check that certificate just now. Please try again, or call or text me at (848) 230-5995"
          : "I couldn't open the checkout just now. Please try again, or call or text me at (848) 230-5995",
    });
  }
};

export const config = { path: '/api/gift' };
