// Paying with a gift certificate on the booking page. Invented names and numbers.
let pwmod;
for (const spec of ['playwright', '/opt/npm-tools/node_modules/playwright/index.js']) {
  try { pwmod = await import(spec); break } catch (e) {}
}
if (!pwmod) { console.log('SKIP  playwright is not installed here'); process.exit(0) }
const { chromium } = pwmod.default ?? pwmod;

import http from 'http'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const server=http.createServer((req,res)=>{
  const f=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('no')}
  const ext=path.extname(f);res.writeHead(200,{'content-type':ext==='.html'?'text/html':ext==='.css'?'text/css':'text/javascript'});res.end(d)})});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const BASE=`http://127.0.0.1:${server.address().port}`;
const PAGE=`${BASE}/book.html`;

const NOW=new Date('2027-02-10T12:00:00-05:00').getTime();
const H=3600*1000, pad=n=>String(n).padStart(2,'0');
const t=new Date(NOW+6*24*H);
const DATE=`${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`;
const EXEC='G4JZOME4BD7FALXANU2OTDGK', EAR='RJAFT6KQBA6Z2BCO7M5ZGPOS';

const browser=await chromium.launch();
let failures=0;
const check=(l,c,d='')=>{ if(!c){failures++;console.log(`FAIL  ${l}`);if(d)console.log('        '+String(d).slice(0,300))} else console.log(`PASS  ${l}`) };

async function session({saved=[], viewport}={}) {
  const ctx=await browser.newContext({timezoneId:'America/New_York', ...(viewport?{viewport,deviceScaleFactor:2}:{})});
  const page=await ctx.newPage(); await page.clock.setFixedTime(NOW);
  const seen=[], gifts=[], errs=[];
  page.on('pageerror',e=>errs.push(e.message));
  await page.route('**/api/square*', async route=>{
    const req=route.request();
    const J=(status,o)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(o)});
    if(req.method()==='GET') return J(200,{slots:[`${DATE}T15:00:00-05:00`]});
    const body=JSON.parse(req.postData()||'{}'); seen.push(body);
    if(body.action==='paylink') return J(200,{covered:true,serial:'SBS-W001'});
    return J(200,{booking:{id:'BK_NEW',status:'ACCEPTED',
      ...(body.giftCert==='SBS-022'?{gift:{serial:'SBS-022',serviceId:null,serviceName:'',value:60,price:60}}
        :body.giftCert?{gift:{serial:body.giftCert,serviceId:body.giftService,serviceName:'The Executive',price:60}}:{})}});
  });
  await page.route('**/api/gift', async route=>{
    const body=JSON.parse(route.request().postData()||'{}'); gifts.push(body);
    const J=(status,o)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(o)});
    const s=String(body.serial).toUpperCase().replace(/\W/g,'');
    if(['SBSW001','SBSW1','W1'].includes(s)) return body.services.includes(EXEC)
      ? J(200,{serial:'SBS-W001',serviceId:EXEC,serviceName:'The Executive',price:60,printed:false})
      : J(400,{error:'That certificate is for The Executive. Add it to your visit to use the certificate',needs:EXEC,serial:'SBS-W001'});
    if(['SBS022','SBS22','22'].includes(s)) return J(200,{serial:'SBS-022',serviceId:null,serviceName:'',value:100,balance:100,price:60,printed:true});
    if(s==='SBS030') return body.chosen
      ? J(200,{serial:'SBS-030',serviceId:body.chosen,serviceName:'X',price:0,printed:true})
      : J(400,{error:'Which service is the certificate for?',choose:body.services,serial:'SBS-030'});
    return J(400,{error:"I can't find that certificate number. Please check it, or call or text me at (848) 230-5995"});
  });
  await page.addInitScript(([s])=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('sbs_bookings',JSON.stringify(s));
      localStorage.setItem('sbs_client',JSON.stringify({fn:'Pat',ln:'Example',ph:'7325550101',em:'pat@example.com'}));
      sessionStorage.setItem('seeded','1');
    }
  },[saved]);
  await page.goto(PAGE); await page.waitForTimeout(400);
  return {page,seen,gifts,errs,ctx};
}
async function toDetails(page, ids=['executive']){
  for(const id of ids){ await page.locator(`.svc[data-id="${id}"], .svc:has-text("${id==='executive'?'The Executive':'Ear Waxing'}")`).first().click(); await page.waitForTimeout(120); }
  await page.locator('#pickBar button').click(); await page.waitForTimeout(500);
  await page.locator('button.day:not([disabled]):not(.full)').first().click(); await page.waitForTimeout(300);
  await page.locator('.slot').first().click(); await page.waitForTimeout(200);
  const cont=page.locator('#toS3'); if(await cont.isVisible()) await cont.click();
  await page.waitForTimeout(300);
}

/* ---- 1. the choice is there, and paying at the visit is the default ---- */
{
  const {page,errs,ctx}=await session();
  await toDetails(page);
  check('How you’ll pay offers a gift certificate', await page.locator('#payOpts').isVisible() && /Gift certificate/.test(await page.locator('#payOpts').innerText()));
  check('paying at the visit is chosen to start', await page.locator('input[name="payWay"][value="visit"]').isChecked());
  check('the number box only shows once chosen', !(await page.locator('#giftEntry').isVisible()));
  await page.locator('#payGift').check(); await page.waitForTimeout(150);
  check('choosing it opens the number box', await page.locator('#gc').isVisible());
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 2. a certificate that covers the visit: $0 due, nothing to bring ---- */
{
  const {page,seen,gifts,errs,ctx}=await session();
  await toDetails(page);
  await page.locator('#payGift').check();
  await page.fill('#gc','sbs w1'); await page.click('#gcBtn'); await page.waitForTimeout(400);
  check('the check sends the number and the services', gifts[0]?.action==='check' && gifts[0]?.services?.includes(EXEC), JSON.stringify(gifts[0]));
  const msg=await page.locator('#gcMsg').innerText();
  check('it confirms what it covers', /SBS-W001 covers The Executive/.test(msg) && /Nothing to bring/.test(msg), msg);
  const sum=await page.locator('#sum').innerText();
  check('the summary shows the certificate and $0 due', /Gift Certificate SBS-W001/i.test(sum) && /Due at Your Visit\s*\$0/i.test(sum), sum);
  check('the number is shown tidied', await page.inputValue('#gc')==='SBS-W001');
  await page.click('#confirmBtn'); await page.waitForTimeout(500);
  const book=seen.find(s=>!s.action);
  check('the booking carries the certificate', book?.giftCert==='SBS-W001' && book?.giftService===EXEC, JSON.stringify(book));
  const note=await page.locator('#confNote').innerText();
  check('the confirmation says nothing to pay or bring', /nothing to pay and nothing to bring/.test(note), note);
  check('Pay Ahead is not offered for a covered visit', !(await page.locator('#payNow').isVisible()));
  check('the summary on the confirmation shows it too', /Due at Your Visit\s*\$0/i.test(await page.locator('#sum2').innerText()));
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('sbs_bookings')));
  check('the saved visit remembers the certificate', saved.find(b=>b.id==='BK_NEW')?.gift?.serial==='SBS-W001', JSON.stringify(saved));
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 3. chosen but not applied: the booking waits ---- */
{
  const {page,seen,ctx}=await session();
  await toDetails(page);
  await page.locator('#payGift').check(); await page.fill('#gc','SBS-W001');
  await page.click('#confirmBtn'); await page.waitForTimeout(300);
  check('it asks them to tap Apply first', /Tap Apply/.test(await page.locator('#gcMsg').innerText()));
  check('nothing was booked', !seen.some(s=>!s.action));
  await ctx.close();
}

/* ---- 4. wrong number, wrong service ---- */
{
  const {page,ctx}=await session();
  await toDetails(page,['earwax']);
  await page.locator('#payGift').check();
  await page.fill('#gc','SBS-W404'); await page.click('#gcBtn'); await page.waitForTimeout(300);
  check('an unknown number says so', /can't find that certificate/.test(await page.locator('#gcMsg').innerText()));
  await page.fill('#gc','SBS-W001'); await page.click('#gcBtn'); await page.waitForTimeout(300);
  check('a certificate for another service says what to add', /for The Executive\. Add it/.test(await page.locator('#gcMsg').innerText()));
  check('the summary is unchanged', !/Gift Certificate/i.test(await page.locator('#sum').innerText()));
  await ctx.close();
}

/* ---- 5. a printed one with the service written in: pick which ---- */
{
  const {page,seen,gifts,ctx}=await session();
  await toDetails(page,['executive','earwax']);
  await page.locator('#payGift').check();
  await page.fill('#gc','SBS-030'); await page.click('#gcBtn'); await page.waitForTimeout(300);
  check('it asks which service', await page.locator('#gcChoose').isVisible() && /Which service/.test(await page.locator('#gcChoose').innerText()));
  await page.locator('#gcChoose button',{hasText:'Ear Waxing'}).click(); await page.waitForTimeout(300);
  check('the choice goes with the check', gifts[gifts.length-1]?.chosen===EAR);
  const sum=await page.locator('#sum').innerText();
  check('the price comes from the menu: $80 less $20 is $60 due', /Ear Waxing\s*−\$20/.test(sum.replace(/&minus;/g,'−')) && /Due at Your Visit\s*\$60/i.test(sum), sum);
  await page.click('#confirmBtn'); await page.waitForTimeout(400);
  check('the booking names the service chosen', seen.find(s=>!s.action)?.giftService===EAR);
  check('Pay Ahead is still offered for the rest', await page.locator('#payNow').isVisible());
  await ctx.close();
}

/* ---- 6. an upcoming visit covered by a certificate ---- */
{
  const SOON=new Date(NOW+3*24*H).toISOString();
  const CARD={id:'BK1',svcIds:['executive'],svcNames:['The Executive'],price:60,min:45,startISO:SOON,
              gift:{serial:'SBS-W001',serviceId:EXEC,serviceName:'The Executive',price:60}};
  const {page,errs,ctx}=await session({saved:[CARD]});
  const txt=await page.locator('#upcoming').innerText();
  check('it shows the certificate on the visit', /Gift certificate SBS-W001 covers The Executive/.test(txt), txt);
  check('it doesn’t offer Pay Ahead', !(await page.locator('#upcoming .up-pay').count()));
  check('Reschedule and Cancel are still there', await page.locator('#upcoming button',{hasText:'Reschedule'}).isVisible() && await page.locator('#upcoming button.danger').isVisible());
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 7. a printed certificate with $100 written in ---- */
{
  const {page,seen,errs,ctx}=await session();
  await toDetails(page);
  await page.locator('#payGift').check();
  await page.fill('#gc','22'); await page.click('#gcBtn'); await page.waitForTimeout(400);
  const msg=await page.locator('#gcMsg').innerText();
  check('a $100 certificate takes $60 off and keeps $40 for next time', /SBS-022 takes \$60 off\. \$40 stays on it for next time\./.test(msg) && !/Which service/.test(await page.locator('#gcChoose').innerText()), msg);
  const sum=await page.locator('#sum').innerText();
  check('on a $60 visit it pays $60 and nothing is due', /Gift Certificate SBS-022\s*−\$60/i.test(sum.replace(/&minus;/g,'−')) && /Due at Your Visit\s*\$0/i.test(sum), sum);
  if (process.env.SBS_SHOTS) { await page.locator('#sum').scrollIntoViewIfNeeded(); await page.screenshot({path: process.env.SBS_SHOTS + '/gift-value-sum.png'}); }
  await page.click('#confirmBtn'); await page.waitForTimeout(500);
  const book=seen.find(s=>!s.action);
  check('the booking carries it with no service', book?.giftCert==='SBS-022' && !book.giftService, JSON.stringify(book));
  const note=await page.locator('#confNote').innerText();
  check('the confirmation says $60 off and nothing to pay', /SBS-022 takes \$60 off, so there.s nothing to pay/.test(note), note);
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('sbs_bookings')));
  check('the saved visit remembers its $60 share', saved.find(b=>b.id==='BK_NEW')?.gift?.price===60, JSON.stringify(saved));
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}
{
  const SOON=new Date(NOW+3*24*H).toISOString();
  const CARD={id:'BK2',svcIds:['executive','earwax'],svcNames:['The Executive','Ear Waxing'],price:120,min:60,startISO:SOON,
              gift:{serial:'SBS-022',serviceId:null,serviceName:'',value:100,price:100}};
  const {page,errs,ctx}=await session({saved:[CARD]});
  const txt=await page.locator('#upcoming').innerText();
  check('a visit over $100 shows the $100 off', /Gift certificate SBS-022 takes \$100 off/.test(txt), txt);
  check('...and still offers Pay Ahead for the rest', await page.locator('#upcoming .up-pay').count()>0);
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 8. phone layout ---- */
{
  const {page,ctx}=await session({viewport:{width:390,height:844}});
  await toDetails(page);
  await page.locator('#payGift').check();
  await page.fill('#gc','SBS-W001'); await page.click('#gcBtn'); await page.waitForTimeout(400);
  const over=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
  check('nothing spills sideways on a phone', !over);
  if (process.env.SBS_SHOTS) {
    await page.locator('#sum').scrollIntoViewIfNeeded();
    await page.screenshot({path: process.env.SBS_SHOTS + '/gift-sum.png'});
    await page.locator('#payOpts').scrollIntoViewIfNeeded();
    await page.screenshot({path: process.env.SBS_SHOTS + '/gift-opts.png'});
  }
  await ctx.close();
}

await browser.close(); server.close();
console.log(failures?`\n${failures} FAILED`:'\nall passed');
process.exit(failures?1:0);
