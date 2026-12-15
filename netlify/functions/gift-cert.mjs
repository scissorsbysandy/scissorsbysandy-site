/**
 * The filled-in gift certificate, as a picture or a print-ready PDF.
 *
 *   GET /api/gift-cert?ref=GIFT-XXXXXXXX&k=<key>&f=png|pdf
 *
 * The emails attach these links (Zapier fetches them when it sends). The key
 * is random and stored with the purchase, and nothing is served until the
 * purchase is paid and numbered, so the address can't be guessed or used to
 * print certificates nobody paid for.
 */
import { renderCertificate, certificatePdf } from '../shared/certificate.mjs';
import { isRef } from '../shared/gift.mjs';
import { giftStore } from './gift.mjs';

const notFound = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });

export default async (request, context) => {
  const url = new URL(request.url);
  const ref = url.searchParams.get('ref') || '';
  const key = url.searchParams.get('k') || '';
  const pdf = url.searchParams.get('f') === 'pdf';
  if (!isRef(ref) || !/^[0-9a-f]{32}$/.test(key)) return notFound();

  const r = await giftStore(context).get(ref, { type: 'json' });
  if (!r || !r.serial || r.certKey !== key) return notFound();

  const png = await renderCertificate({ serviceName: r.serviceName, to: r.to, serial: r.serial, validThrough: r.validThrough, value: r.value });
  const body = pdf ? await certificatePdf(png) : png;
  const file = `Scissors-by-Sandy-Gift-Certificate-${r.serial}.${pdf ? 'pdf' : 'png'}`;
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': pdf ? 'application/pdf' : 'image/png',
      'content-disposition': `attachment; filename="${file}"`,
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex',
    },
  });
};

export const config = { path: '/api/gift-cert' };
