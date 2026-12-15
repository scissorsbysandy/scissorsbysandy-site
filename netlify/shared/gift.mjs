/**
 * Buying a gift certificate on the website.
 *
 * The buyer picks a service, gives the name to put on the certificate and their
 * own email, and pays on Square's checkout page. Square is only the till: its
 * name never appears on the gift page. Once Square says the order is paid,
 * the certificate is filled in (certificate.mjs) and emailed to the buyer, and
 * Sandy gets a confirmation with the same certificate attached.
 *
 * A dollar certificate (15 Dec 2026): the buyer picks an amount instead of a
 * service, $20 to $1,000 in whole dollars. It is good toward any service and
 * works like the printed dollar certificates: each visit takes what it can of
 * what is left, and the client pays the rest of a visit that costs more.
 *
 * Nothing here trusts the browser for money. The page sends the service's
 * Square id; the price and name come from Square's own catalog, so the
 * checkout always charges what the service costs in Square today.
 *
 * Every purchase is kept in a Blobs store under its reference (GIFT-XXXXXXXX)
 * until it is paid and both emails have gone, so a buyer who closes the tab
 * on Square's thank-you page still gets their email: the sweep finds it.
 */

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I to misread
const KEEP_UNPAID_DAYS = 3;                              // an abandoned checkout is forgotten after this
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MIN_DOLLARS = 20;
export const MAX_DOLLARS = 1000;
/** What a dollar certificate is called on the certificate, the emails and in Square. */
export const valueName = (value) => `$${Number(value).toLocaleString('en-US')} toward any service`;

export function newRef(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = random(8);
  return 'GIFT-' + Array.from(bytes, (b) => REF_CHARS[b % REF_CHARS.length]).join('');
}
export const isRef = (r) => /^GIFT-[A-Z2-9]{8}$/.test(String(r || ''));

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Checks what the buyer typed. Throws a 400 with words a client can act on. */
export function readOrder(body) {
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  const order = {
    service: clean(body.service, 40),
    // A dollar certificate: whole dollars, or 0 for a service.
    value: body.amount == null || body.amount === '' ? 0 : Number(body.amount),
    to: clean(body.to, 40),
    firstName: clean(body.firstName, 40),
    lastName: clean(body.lastName, 40),
    email: clean(body.email, 120).toLowerCase(),
    phone: clean(body.phone, 30),
    message: clean(body.message, 300),
  };
  if (order.value) {
    if (!Number.isInteger(order.value) || order.value < MIN_DOLLARS || order.value > MAX_DOLLARS) {
      throw bad(`Please choose an amount from $${MIN_DOLLARS} to $${MAX_DOLLARS.toLocaleString('en-US')}, in whole dollars`);
    }
    order.service = '';
  } else if (!/^[A-Z0-9]{10,40}$/.test(order.service)) throw bad('Please choose a service or an amount');
  if (!order.to) throw bad('Please add the name to put on the certificate');
  if (!order.firstName) throw bad('Please add your name');
  if (!EMAIL_RE.test(order.email)) throw bad('Please check your email address, so I can send you the certificate');
  return order;
}

/** The service's name and today's price, from Square's catalog. */
export async function catalogService(square, variationId) {
  const notOffered = Object.assign(new Error("That service isn't on my menu just now. Please call or text me at (848) 230-5995"), { status: 400 });
  let res;
  try {
    res = await square('/v2/catalog/object/' + encodeURIComponent(variationId) + '?include_related_objects=true');
  } catch (err) {
    if (err.status === 404) throw notOffered;
    throw err;
  }
  const v = res.object;
  if (!v || v.type !== 'ITEM_VARIATION' || v.is_deleted) throw notOffered;
  const item = (res.related_objects || []).find((o) => o.type === 'ITEM' && o.id === v.item_variation_data?.item_id);
  if (!item || item.is_deleted || item.item_data?.product_type !== 'APPOINTMENTS_SERVICE') throw notOffered;
  const price = v.item_variation_data?.price_money;
  if (!price || !(Number(price.amount) > 0)) throw notOffered;
  return { name: item.item_data.name, price: { amount: Number(price.amount), currency: price.currency || 'USD' } };
}

export const dollars = (cents) => '$' + (Number(cents || 0) / 100).toFixed(2).replace(/\.00$/, '');

/** E.164 for Square, or nothing: the phone is optional and never blocks a purchase. */
function phoneE164(raw) {
  const d = String(raw || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? '+1' + d : '';
}

/**
 * Makes Square's checkout page for one certificate and remembers the purchase.
 * `site` is where Square sends the buyer back afterwards (the live site or a preview).
 */
export async function createGift(body, { square, setup, store, site, now = () => new Date() }) {
  const order = readOrder(body);
  // A dollar certificate is priced by its amount; a service by Square's catalog.
  const svc = order.value
    ? { name: valueName(order.value), price: { amount: order.value * 100, currency: 'USD' } }
    : await catalogService(square, order.service);
  const { locationId } = await setup();
  const ref = newRef();
  const buyer = [order.firstName, order.lastName].filter(Boolean).join(' ');
  const phone = phoneE164(order.phone);

  const { payment_link: link } = await square('/v2/online-checkout/payment-links', {
    method: 'POST',
    body: {
      idempotency_key: crypto.randomUUID(),
      description: `Gift certificate ${ref}`,
      order: {
        location_id: locationId,
        reference_id: ref,
        line_items: [{
          // A line of its own, not the bookable service: the visit hasn't
          // happened, and the sale should read as a gift certificate in Square.
          name: `Gift certificate: ${svc.name}`,
          quantity: '1',
          base_price_money: svc.price,
          note: `For ${order.to}`,
        }],
      },
      checkout_options: {
        allow_tipping: false,
        ask_for_shipping_address: false,
        redirect_url: `${site}/gift-certificates/?bought=${ref}`,
      },
      pre_populated_data: {
        buyer_email: order.email,
        ...(phone ? { buyer_phone_number: phone } : {}),
      },
      payment_note: `Gift certificate ${ref}: ${svc.name} for ${order.to}, bought by ${buyer}`.slice(0, 500),
    },
  });

  const record = {
    ref, status: 'pending', createdAt: now().toISOString(),
    orderId: link.order_id, linkId: link.id,
    serviceId: order.value ? null : order.service, serviceName: svc.name, amount: svc.price.amount,
    ...(order.value ? { value: order.value } : {}),
    to: order.to, firstName: order.firstName, lastName: order.lastName,
    email: order.email, phone: order.phone, message: order.message, site,
  };
  await store.setJSON(ref, record);
  return { url: link.url || link.long_url, ref };
}

/** Square's word on whether the order is paid in full. */
export async function orderPaid(square, orderId) {
  if (!orderId) return null;
  const { order } = await square('/v2/orders/' + encodeURIComponent(orderId));
  if (!order) return null;
  const tendered = (order.tenders || []).length > 0;
  const owed = Number(order.net_amount_due_money?.amount ?? 1);
  return tendered && owed === 0 ? order : null;
}

/** What the gift page shows the buyer once they're back. Never their email or phone. */
const forPage = (r) => ({ paid: true, service: r.serviceName, to: r.to, firstName: r.firstName, serial: r.serial || '', ...(r.value ? { value: r.value } : {}) });

/** "December 2, 2028": two years from the purchase, in the shop's time zone. */
export function validThroughFrom(iso) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: 'long', day: 'numeric',
  }).formatToParts(new Date(iso || Date.now())).map((p) => [p.type, p.value]));
  return `${parts.month} ${parts.day}, ${Number(parts.year) + 2}`;
}

/**
 * The next certificate number: SBS-W001, SBS-W002 ... (W for the website, so
 * they never clash with the printed SBS-0xx certificates at the shop).
 * Safe when two purchases settle at once: the counter only moves on a matching write.
 */
export async function nextSerial(store, prefix = 'SBS-W') {
  for (let i = 0; i < 20; i++) {
    const cur = await store.getWithMetadata('serial-counter', { type: 'json' });
    const n = (cur?.data?.n || 0) + 1;
    const res = cur
      ? await store.setJSON('serial-counter', { n }, { onlyIfMatch: cur.etag })
      : await store.setJSON('serial-counter', { n }, { onlyIfNew: true });
    if (!res || res.modified !== false) return prefix + String(n).padStart(3, '0');
  }
  throw new Error('could not number the certificate');
}

const token = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** The links the emails attach. Unguessable, and they only work once the purchase is paid. */
export const certLinks = (r) => {
  const q = `ref=${encodeURIComponent(r.ref)}&k=${r.certKey}`;
  return { png: `${r.site}/api/gift-cert?${q}&f=png`, pdf: `${r.site}/api/gift-cert?${q}&f=pdf` };
};

/**
 * Has this purchase been paid? If so, number the certificate and send the two
 * emails (the buyer gets the certificate, Sandy gets the confirmation) exactly
 * once. Safe to run from the page and the sweep at the same moment: only the
 * run that claims the purchase sends anything.
 */
export async function settle(ref, { square, store, mail, now = () => new Date(), serialPrefix = 'SBS-W' }) {
  let r = await store.get(ref, { type: 'json' });
  if (!r) return { paid: false, unknown: true };
  if (r.status === 'sent') return forPage(r);

  const order = await orderPaid(square, r.orderId);
  if (!order) return { paid: false };

  // Claim it: the first run to write the claim sends; anyone else just reports paid.
  const claim = await store.setJSON('claim/' + ref, { at: now().toISOString() }, { onlyIfNew: true });
  if (claim && claim.modified === false) return forPage(r);

  try {
    if (!r.serial) {
      const paidAt = order.updated_at || now().toISOString();
      r = {
        ...r, status: 'paid', paidAt,
        paidAmount: Number(order.total_money?.amount ?? r.amount),
        serial: await nextSerial(store, serialPrefix),
        validThrough: validThroughFrom(paidAt),
        certKey: token(),
      };
      await store.setJSON(ref, r);
      // So the number can be looked up when it is used to book (redeem.mjs).
      await store.setJSON('serial/' + r.serial, { ref });
    }
    const links = certLinks(r);
    await mail({ kind: 'gift', gift: { ...r, certPng: links.png, certPdf: links.pdf } });
  } catch (err) {
    // Let the next sweep try again rather than lose the emails. The number stays with the purchase.
    await store.delete('claim/' + ref);
    throw err;
  }
  r = { ...r, status: 'sent', sentAt: now().toISOString() };
  await store.setJSON(ref, r);
  return forPage(r);
}

/** Every few minutes: settle anything paid, forget checkouts nobody finished. */
export async function sweepGifts({ square, store, mail, now = () => new Date(), serialPrefix = 'SBS-W' }) {
  const report = { checked: 0, sent: [], forgotten: 0, failed: 0 };
  const { blobs } = await store.list();
  for (const { key } of blobs) {
    if (!isRef(key)) continue;
    const r = await store.get(key, { type: 'json' });
    if (!r || r.status === 'sent') continue;
    report.checked++;
    try {
      const out = await settle(key, { square, store, mail, now, serialPrefix });
      if (out.paid) { report.sent.push(key); continue; }
    } catch (err) {
      report.failed++;
      console.error('gift settle failed', key, err.message);
      continue;
    }
    const age = now().getTime() - Date.parse(r.createdAt || 0);
    if (age > KEEP_UNPAID_DAYS * 86400000) { await store.delete(key); report.forgotten++; }
  }
  return report;
}
