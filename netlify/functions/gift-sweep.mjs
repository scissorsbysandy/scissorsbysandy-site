/**
 * Every 5 minutes: has a gift certificate been paid for that nobody has been
 * told about yet? The gift page settles a purchase the moment the buyer comes
 * back from Square, but a buyer who closes the tab on Square's own receipt
 * never comes back. This catches those, so Sandy and the buyer always get
 * their emails. Scheduled functions only run on the live site.
 */
import { getStore } from '@netlify/blobs';
import { square } from './square.mjs';
import { mailer } from './waitlist.mjs';
import { sweepGifts } from '../shared/gift.mjs';

export default async () => {
  try {
    const report = await sweepGifts({
      square,
      store: getStore({ name: 'gifts', consistency: 'strong' }),
      mail: mailer(),
    });
    if (report.sent.length || report.forgotten || report.failed) console.log('gift sweep:', JSON.stringify(report));
  } catch (err) {
    console.error('gift sweep failed:', err.message);
  }
  return new Response('OK');
};

export const config = { schedule: '*/5 * * * *' };
