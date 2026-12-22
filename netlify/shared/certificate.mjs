/**
 * Draws a filled-in Scissors by Sandy gift certificate.
 *
 * The artwork is the approved certificate (SBS-001, The Executive, Oct 2026)
 * with its variable areas painted out (netlify/assets/certificate/base.png).
 * Everything else is set here on top of it, with the same fonts, sizes,
 * tracking and baselines measured from that certificate, so a certificate
 * bought online matches the ones Sandy hands out at the shop. The one change:
 * the name is set in a script face.
 *
 *   renderCertificate({ serviceName, to, serial, validThrough, validLine, value }) -> PNG Buffer (1933 x 1195, 300 dpi)
 *   value: a dollar certificate's amount, printed on the ribbon instead of a service
 *   (validLine replaces "Valid through <date>", for the website's sample pictures)
 *   certificatePdf(png) -> PDF Buffer at the true trim size, 6.44 x 3.98 in
 */
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

// Netlify bundles functions elsewhere; included_files keeps this folder beside them.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = [
  path.join(HERE, '../assets/certificate'),
  path.join(process.cwd(), 'netlify/assets/certificate'),
  '/var/task/netlify/assets/certificate',
].find((p) => fs.existsSync(path.join(p, 'base.png')));

const FONTS = {
  serifb: ['DejaVuSerif-Bold.ttf', 'SBS Serif Bold'],
  sans: ['DejaVuSans.ttf', 'SBS Sans'],
  sansb: ['DejaVuSans-Bold.ttf', 'SBS Sans Bold'],
  script: ['PinyonScript-Regular.ttf', 'SBS Script'],
};
let ready = false;
function loadFonts() {
  if (ready) return;
  if (!ASSETS) throw new Error('certificate artwork not found');
  for (const [file, family] of Object.values(FONTS)) GlobalFonts.registerFromPath(path.join(ASSETS, file), family);
  ready = true;
}

const NAVY = '#0E1A26', CREAM = '#F4EFE4', CREAM_SOFT = '#D6D6CC';
const GOLD = '#F8D094', GOLD_DEEP = '#A27E3C', GOLD_HI = '#FFF2B8', GOLD_LO = '#D1A265';
const COL_L = 350, COL_R = 1783;

// The ribbon carries a short name; the line under it says what the visit is.
export const CERT_TEXT = {
  'The Executive': ['THE EXECUTIVE', 'Scissors-only precision cut · wash and finish'],
  'The Signature': ['THE SIGNATURE', 'Clipper and scissor cut · wash and finish'],
  'The Fresh Fade': ['THE FRESH FADE', 'Clippers-only skin fade · wash and finish'],
  'The Regiment': ['THE REGIMENT', 'The classic crew cut · wash and finish'],
  'The Royal Roots': ['THE ROYAL ROOTS', 'Wash and cut for young gentlemen, 12 and under'],
  'The Majesty Hot Towel Straight-Razor Shave': ['THE MAJESTY', 'Hot towel straight-razor shave · steam, exfoliation and mini facial'],
  'The Royal Hot Towel Straight-Razor Shave': ['THE ROYAL', 'Hot towel straight-razor shave · beard trim'],
  // the names before 21 Dec 2026: certificates sold under them must still read right
  'The Majesty Hot Towel Shave': ['THE MAJESTY', 'Hot towel straight-razor shave · steam, exfoliation and mini facial'],
  'The Royal Hot Towel Shave': ['THE ROYAL', 'Hot towel straight-razor shave · beard trim'],
  'The Statesman Beard Shaping': ['THE STATESMAN', 'Beard sculpting and detailing · hot towel'],
  'The Sovereign': ['THE SOVEREIGN', 'The Executive cut · The Majesty Hot Towel Straight-Razor Shave'],
  'The Regent': ['THE REGENT', 'The Signature cut · The Majesty Hot Towel Straight-Razor Shave'],
  'The Ambassador': ['THE AMBASSADOR', 'The Signature cut · The Royal Hot Towel Straight-Razor Shave'],
  'The Officer': ['THE OFFICER', 'The Regiment cut · The Royal Hot Towel Straight-Razor Shave'],
  'The Gentleman': ['THE GENTLEMAN', 'The Signature cut · The Statesman Beard Shaping'],
  'The Diplomat': ['THE DIPLOMAT', 'The Signature cut · Scalp Treatment'],
  'Mini Facial': ['MINI FACIAL', 'Steam, cleanse, exfoliation, mask and moisturizer'],
  'Scalp Treatment': ['SCALP TREATMENT', 'A cleansing, nourishing scalp therapy'],
  'Nose Waxing': ['NOSE WAXING', 'Precise, gentle nose waxing'],
  'Ear Waxing': ['EAR WAXING', 'Gentle, hygienic ear waxing'],
  'Eyebrow Waxing': ['EYEBROW WAXING', 'Eyebrow shaping and waxing'],
  'Grey Blending': ['GREY BLENDING', 'A soft, natural grey blend'],
};
export const certText = (name) => CERT_TEXT[name] || [String(name || '').toUpperCase(), ''];

/* Tracked text, placed by the INK edge (as the original was measured). */
function layout(ctx, s, track) {
  const xs = []; let x = 0;
  for (let i = 0; i < s.length; i++) { xs.push(x); x += ctx.measureText(s[i]).width + (i < s.length - 1 ? track : 0); }
  return xs;
}
function inkBox(ctx, s, track) {
  const xs = layout(ctx, s, track);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === ' ') continue;
    const m = ctx.measureText(s[i]);
    lo = Math.min(lo, xs[i] - m.actualBoundingBoxLeft);
    hi = Math.max(hi, xs[i] + m.actualBoundingBoxRight);
  }
  return [lo, hi];
}
function text(ctx, s, font, px, track, baseline, fill, { left, right } = {}) {
  ctx.font = `${px}px "${FONTS[font][1]}"`;
  ctx.fillStyle = fill; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const xs = layout(ctx, s, track);
  const [x0, x1] = inkBox(ctx, s, track);
  const ox = left != null ? left - x0 : right - x1;
  for (let i = 0; i < s.length; i++) ctx.fillText(s[i], ox + xs[i], baseline);
  return [ox + x0, ox + x1];
}
function inkWidth(ctx, s, font, px, track) {
  ctx.font = `${px}px "${FONTS[font][1]}"`;
  const [a, b] = inkBox(ctx, s, track); return b - a;
}

function ribbon(ctx, x0, x1, y0 = 506, y1 = 614, notch = 39) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, GOLD_HI); g.addColorStop(0.5, GOLD); g.addColorStop(1, GOLD_LO);
  const mid = (y0 + y1 + 1) / 2;
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x1 + 1, y0); ctx.lineTo(x1 + 1 - notch, mid); ctx.lineTo(x1 + 1, y1 + 1);
  ctx.lineTo(x0, y1 + 1); ctx.lineTo(x0 + notch, mid); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
}

export async function renderCertificate({ serviceName, to, serial, validThrough, validLine, value }) {
  loadFonts();
  const base = await loadImage(path.join(ASSETS, 'base.png'));
  const cv = createCanvas(base.width, base.height);
  const ctx = cv.getContext('2d');
  ctx.drawImage(base, 0, 0);

  // A dollar certificate (15 Dec 2026): the amount on the ribbon.
  const [ribbonText, subtitle] = Number(value) > 0 ? [`$${Number(value).toLocaleString('en-US')}`, 'Toward any haircut, shave or treatment'] : certText(serviceName);
  // ribbon + service (15 pt serif bold, navy)
  const RP = 62, RT = 7.08;
  ribbon(ctx, COL_L - 53, COL_L + Math.round(inkWidth(ctx, ribbonText, 'serifb', RP, RT)) + 56);
  text(ctx, ribbonText, 'serifb', RP, RT, 584, NAVY, { left: 351 });
  if (subtitle) text(ctx, subtitle, 'sans', 33, 0, 688, CREAM_SOFT, { left: 352 });

  // "Presented to" and the name, in script, on a gold rule
  text(ctx, 'Presented to', 'sans', 35, 0.18, 819, CREAM, { left: 353 });
  const name = String(to || '').trim();
  const maxW = COL_R - 610;                       // the name may run to the right edge of the column
  let px = 118;
  while (px > 60 && inkWidth(ctx, name, 'script', px, 0) > maxW) px -= 2;
  const nameGrad = ctx.createLinearGradient(0, 830 - px * 0.75, 0, 830);
  nameGrad.addColorStop(0, GOLD_HI); nameGrad.addColorStop(1, GOLD);
  const [, nx1] = text(ctx, name, 'script', px, 0, 832, nameGrad, { left: 606 });
  ctx.fillStyle = GOLD_DEEP;
  ctx.fillRect(595, 856, Math.max(1125, Math.round(nx1) + 14) - 595 + 1, 5);

  // footer, two lines, exactly as on the approved certificate (SBS-001, 8 pt).
  // NJ wants the expiry and a phone number in 10 pt on the certificate OR the
  // receipt: the buyer's email carries both, larger than that.
  text(ctx, `No. ${serial}`, 'sans', 33, 2, 975, CREAM_SOFT, { left: 353 });
  text(ctx, 'By appointment · (848) 230-5995', 'sans', 33, 1.97, 975, CREAM_SOFT, { right: 1779 });
  const [, lx1] = text(ctx, validLine || `Valid through ${validThrough}`, 'sans', 33, 1.96, 1038, CREAM_SOFT, { left: 350 });
  // The website keeps the original's wide spacing unless a long date (September)
  // would crowd it; then it tightens just enough to keep a clear gap.
  let track = 17.17;
  while (track > 8 && 1779 - inkWidth(ctx, 'SCISSORSBYSANDY.COM', 'sansb', 33, track) - lx1 < 60) track -= 0.5;
  const [wx0] = text(ctx, 'SCISSORSBYSANDY.COM', 'sansb', 33, track, 1037, GOLD, { right: 1779 });
  if (wx0 - lx1 < 60) throw new Error('certificate footer collision: ' + Math.round(wx0) + ' ' + Math.round(lx1));

  return cv.encode('png');
}

/** The same picture as a PDF at the true trim size, so it prints right at 100%. */
export async function certificatePdf(png) {
  const doc = await PDFDocument.create();
  doc.setTitle('Scissors by Sandy gift certificate');
  doc.setAuthor('Scissors by Sandy');
  const img = await doc.embedPng(png);
  const w = (img.width / 300) * 72, h = (img.height / 300) * 72;
  const page = doc.addPage([w, h]);
  page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  return Buffer.from(await doc.save());
}
