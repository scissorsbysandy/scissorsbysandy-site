// A gift certificate saved to the client, offered on the booking page: shown only
// for their phone and email, never used until they tap Use It. Invented names and numbers.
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
    if(body.action==='mygifts') return J(200,{gifts:(String(body.phone).replace(/\D/g,'').endsWith('7325550101')&&String(body.email).trim().toLowerCase()==='pat@example.com')
      ? [{serial:'SBS-022',balance:100}] : []});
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


const offer=(page)=>page.locator('#gcSaved');

/* ---- 1. offered, not used ---- */
{
  const {page,seen,gifts,errs,ctx}=await session();
  await toDetails(page);
  await page.waitForTimeout(800);
  const asked=seen.find(s=>s.action==='mygifts');
  check('it asks for saved certificates with the phone and email', asked?.phone && asked?.email==='pat@example.com', JSON.stringify(asked));
  const txt=await offer(page).innerText().catch(()=>'');
  check('Pat sees what is left and a choice', /You have \$100 on gift certificate SBS-022\. Use it for this visit\?/.test(txt) && /Use It/i.test(txt), txt);
  check('it starts unused: paying at the visit is still chosen', await page.locator('input[name="payWay"][value="visit"]').isChecked() && gifts.length===0);
  check('the summary has no certificate until Pat chooses', !/Gift Certificate/i.test(await page.locator('#sum').innerText()));
  check('no keyboard pops up: nothing is focused for typing', await page.evaluate(()=>document.activeElement?.id!=='gc'));
  if (process.env.SBS_SHOTS) { await offer(page).scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.SBS_SHOTS+'/saved-offer.png'}); }
  await page.click('#confirmBtn'); await page.waitForTimeout(500);
  const book=seen.find(s=>!s.action);
  check('booking without tapping it leaves the certificate alone', book && !book.giftCert, JSON.stringify(book));
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 2. Use It, then change of mind, then use it ---- */
{
  const {page,seen,gifts,errs,ctx}=await session({viewport:{width:390,height:844}});
  await toDetails(page);
  await page.waitForTimeout(800);
  await offer(page).getByRole('button',{name:'Use It'}).click(); await page.waitForTimeout(500);
  check('Use It checks the certificate against the visit', gifts[0]?.action==='check' && gifts[0]?.serial==='SBS-022', JSON.stringify(gifts[0]));
  const sum=await page.locator('#sum').innerText();
  check('the summary takes $60 off The Executive and shows $0 due', /Gift Certificate SBS-022/i.test(sum) && /Due at Your Visit\s*\$0/i.test(sum), sum);
  check('it says $40 stays for next time', /\$40 stays on it for next time/.test(await page.locator('#gcMsg').innerText()));
  check('the box says it is being used, and offers to undo', /Using gift certificate SBS-022 for this visit\./.test(await offer(page).innerText()) && /Don.t Use It/i.test(await offer(page).innerText()), await offer(page).innerText());
  if (process.env.SBS_SHOTS) { await offer(page).scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.SBS_SHOTS+'/saved-using.png'}); }
  const over=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
  check('nothing spills sideways on a phone', !over);
  await offer(page).getByRole('button',{name:/Don.t Use It/}).click(); await page.waitForTimeout(300);
  check('Don’t Use It goes back to paying at the visit', await page.locator('input[name="payWay"][value="visit"]').isChecked()
    && !/Gift Certificate/i.test(await page.locator('#sum').innerText()) && /^Use It$/im.test(await offer(page).innerText()));
  await offer(page).getByRole('button',{name:'Use It'}).click(); await page.waitForTimeout(500);
  await page.click('#confirmBtn'); await page.waitForTimeout(600);
  const book=seen.find(s=>!s.action);
  check('booking after Use It carries the certificate', book?.giftCert==='SBS-022', JSON.stringify(book));
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 3. someone else's phone or email: nothing shown ---- */
{
  const {page,seen,errs,ctx}=await session();
  await toDetails(page);
  await page.waitForTimeout(800);
  check('Pat’s details: offered', await offer(page).isVisible());
  await page.fill('#em','other@example.com'); await page.waitForTimeout(900);
  check('a different email: the offer disappears', !(await offer(page).isVisible()));
  await page.fill('#em','pat@example.com'); await page.fill('#ph','(732) 555-0199'); await page.waitForTimeout(900);
  check('a different phone: still nothing', !(await offer(page).isVisible()));
  await page.fill('#ph','(732) 555-0101'); await page.waitForTimeout(900);
  check('back to Pat’s own details: offered again', await offer(page).isVisible());
  check('the typed-number route still works alongside it', await page.locator('#payGift').isVisible());
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 4. a client with nothing saved sees no change at all ---- */
{
  const {page,errs,ctx}=await session();
  await page.evaluate(()=>localStorage.setItem('sbs_client',JSON.stringify({fn:'Lee',ln:'Sample',ph:'7325550202',em:'lee@example.com'})));
  await page.reload(); await page.waitForTimeout(400);
  await toDetails(page); await page.waitForTimeout(800);
  check('no saved certificate: no offer box', !(await offer(page).isVisible()));
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

await browser.close(); server.close();
console.log(failures?`\n${failures} FAILED`:'\nall passed');
process.exit(failures?1:0);
