/**
 * The booking page's waitlist.
 *
 *   POST /api/waitlist {action:'join', date, services, window, firstName, lastName, phone, email, note}
 *        -> { ok, day }            on the list (the client and Sandy are emailed)
 *        -> 409 { error, open }    a time that suits them is open: book it instead
 *   POST /api/waitlist {action:'leave', day, id, token}
 *        -> { removed }            from the link in their email
 *
 * The logic lives in ../shared/waitlist.mjs. See there for how openings are found.
 *
 * Environment (Netlify):
 *   WAITLIST_MAIL_URL   the waitlist workflow's catch hook in Zapier
 *   WAITLIST_MAIL_KEY   shared secret the workflow checks before sending anything
 */
import { getStore } from '@netlify/blobs';
import { offeredTimes as availability, phonesBooked, toE164 } from './square.mjs';
// availability here is the smart times the booking page shows (15 Dec 2026),
// so a waitlist email never names a time the page hides.
import { join, leave, sweep, forgetSeen, makeMailer } from '../shared/waitlist.mjs';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** Previews and tests get their own list, so trying things out never touches real clients. */
export function waitlistStore(context) {
  const live = context?.deploy?.context === 'production';
  return getStore({ name: live ? 'waitlist' : 'waitlist-preview', consistency: 'strong' });
}

/**
 * Emails go through the waitlist workflow in Zapier. On a preview, `site` makes
 * the links in them open the preview, and `testTo` sends every one of them to
 * Luis instead, marked [TEST]: a preview never emails a client or Sandy.
 */
export const mailer = ({ site, testTo } = {}) => makeMailer({
  url: process.env.WAITLIST_MAIL_URL,
  key: process.env.WAITLIST_MAIL_KEY,
  ...(site ? { site } : {}),
  ...(testTo ? { testTo } : {}),
});
const TEST_INBOX = 'luis.mordan@gmail.com';

export default async (request, context) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Bad request' }); }
  // A hidden field people never see. Anything filling it in is a bot.
  if (body.website) return json(200, { ok: true });

  const store = waitlistStore(context);
  const live = context?.deploy?.context === 'production';
  const mail = live ? mailer() : mailer({ site: new URL(request.url).origin, testTo: TEST_INBOX });
  try {
    if (body.action === 'join') {
      const { entry, updated, waiting } = await join(body, { store, availability, toE164 });
      // They are on the list either way; the page only promises an email if one went.
      let emailed = true;
      try {
        await mail({ kind: 'joined', entry, updated, waiting });
      } catch (err) { emailed = false; console.error('waitlist joined email failed:', err.message); }
      return json(200, { ok: true, day: entry.day, window: entry.window, updated, emailed });
    }
    if (body.action === 'leave') {
      const { removed } = await leave(body, { store });
      return json(200, { removed });
    }
    // Testing a preview end to end. Previews have their own list and send every
    // email to the test inbox, so these touch no client. The live site refuses
    // them unless the workflow's key is given.
    const keyOk = !!process.env.WAITLIST_MAIL_KEY && body.key === process.env.WAITLIST_MAIL_KEY;
    if (body.action === 'sweep' && (!live || keyOk)) {
      return json(200, await sweep({ store, availability, phonesBooked, mail }));
    }
    // Preview only: forget what an entry has already been told about, so the
    // next check treats every open time that day as new and emails it.
    if (body.action === 'test-forget' && !live) {
      return json(200, await forgetSeen(body, { store }));
    }
    return json(400, { error: 'Unknown action' });
  } catch (err) {
    console.error('waitlist failed:', err.message);
    const status = [400, 409].includes(err.status) ? err.status : 502;
    return json(status, {
      error: status === 502 ? 'The waitlist is not answering just now. Please call or text me at (848) 230-5995' : err.message,
      ...(err.open ? { open: err.open } : {}),
    });
  }
};

export const config = { path: '/api/waitlist' };
