/**
 * Every 10 minutes: gift certificates Sandy sold at the shop, rung up in Square
 * as the "Gift Certificate" item with the number in the note, are written down
 * so the website knows them when they are used to book; checkouts that used a
 * certificate are taken off it, and certificates are saved to their clients
 * (see shared/shopsales.mjs).
 * Scheduled functions only run on the live site.
 */
import { getStore } from '@netlify/blobs';
import { square, setup } from './square.mjs';
import { catalogService } from '../shared/gift.mjs';
import { sweepShopSales } from '../shared/shopsales.mjs';

const names = new Map();
async function serviceName(id) {
  if (!names.has(id)) {
    try { names.set(id, (await catalogService(square, id)).name); } catch { return ''; }
  }
  return names.get(id);
}

export default async () => {
  try {
    const { locationId } = await setup();
    const report = await sweepShopSales({
      square,
      store: getStore({ name: 'gifts', consistency: 'strong' }),
      locationId,
      serviceName,
    });
    if (report.orders || report.byHand.length || report.used.length || report.linked.length) console.log('shop gift sales:', JSON.stringify(report));
  } catch (err) {
    console.error('shop gift sweep failed:', err.message);
  }
  return new Response('OK');
};

export const config = { schedule: '*/10 * * * *' };
