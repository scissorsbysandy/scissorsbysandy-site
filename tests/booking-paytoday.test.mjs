// "Pay for today's visit" on the booking page: a client in the chair pays from
// their own phone, with a tip, and never twice. Invented names throughout.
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
  if(req.url.startsWith('/fake-square-checkout')){res.writeHead(200,{'content-type':'text/html'});return res.end('<h1>Square checkout</h1>')}
  const f=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);return res.end('no')}
  const ext=path.extname(f);res.writeHead(200,{'content-type':ext==='.html'?'text/html':ext==='.css'?'text/css':'text/javascript'});res.end(d)})});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const BASE=`http://127.0.0.1:${server.address().port}`;
const PAGE=`${BASE}/book.html`;
const SHOTS=process.env.SHOTS||'';

const NOW=new Date('2027-02-11T18:20:00-05:00').getTime();   // a Thursday evening
const MIN=60000, H=60*MIN, DAY=24*H;
const STARTED=new Date(NOW-20*MIN).toISOString();             // 6:00 PM, in the chair
const SOON_TODAY=new Date(NOW+30*MIN).toISOString();          // 6:50 PM, within the hour
const LATER=new Date(NOW+3*DAY).toISOString();
const YESTERDAY=new Date(NOW-DAY).toISOString();

const browser=await chromium.launch();
let failures=0;
const check=(l,c,d='')=>{ if(!c){failures++;console.log(`FAIL  ${l}`);if(d)console.log('        '+d)} else console.log(`PASS  ${l}`) };

async function session({saved=[], client=true, url=PAGE, viewport, paylink, paid=false, found=[]}={}) {
  const ctx=await browser.newContext({timezoneId:'America/New_York', ...(viewport?{viewport,deviceScaleFactor:2,isMobile:true,hasTouch:true}:{})});
  const page=await ctx.newPage(); await page.clock.setFixedTime(NOW);
  const seen=[]; const errs=[];
  page.on('pageerror',e=>errs.push(e.message));
  await page.route('**/api/square*', async route=>{
    const req=route.request();
    const J=(status,o)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(o)});
    if(req.method()==='GET') return J(200,{slots:[]});
    const body=JSON.parse(req.postData()||'{}'); seen.push(body);
    if(body.action==='paylink') return paylink ? J(...paylink) : J(200,{url:BASE+'/fake-square-checkout'});
    if(body.action==='paid') return J(200,{paid});
    if(body.action==='find') return J(200,{client:{firstName:'Pat',lastName:'Example'},bookings:found});
    return J(200,{});
  });
  await page.addInitScript(([s,c])=>{
    if(!sessionStorage.getItem('seeded')){
      localStorage.setItem('sbs_bookings',JSON.stringify(s));
      if(c) localStorage.setItem('sbs_client',JSON.stringify({fn:'Pat',ln:'Example',ph:'7325550101',em:'pat@example.com'}));
      sessionStorage.setItem('seeded','1');
    }
  },[saved,client]);
  await page.goto(url); await page.waitForTimeout(500);
  return {page,seen,errs,ctx};
}
const visit=(id,start,extra={})=>Object.assign({id,svcIds:['fresh-fade'],svcNames:['The Fresh Fade'],price:50,min:40,startISO:start},extra);
const up=async page=>(await page.locator('#upcoming').innerText()).replace(/\s+/g,' ');

/* ---- 1. in the chair: one clear button, no move or cancel ---- */
{
  const {page,seen,errs,ctx}=await session({saved:[visit('BK1',STARTED)]});
  const t=await up(page);
  check('a visit under way shows as Today’s Visit', /TODAY’S VISIT/i.test(t) && /Today at 6:00/.test(t), t);
  check('it shows what they owe, tip optional', /\$50 plus a tip, if you’d like/.test(t), t);
  check('it offers Pay for Today’s Visit', await page.getByRole('button',{name:'Pay for Today’s Visit'}).isVisible());
  check('no Reschedule or Cancel on a visit under way', !/Reschedule|Cancel/i.test(t), t);
  check('it says how they can pay', /Apple Pay, Google Pay or card/.test(t));
  check('the find link mentions paying', /Find it to move, cancel or pay/.test(await page.locator('#findToggle').innerText()));
  await page.getByRole('button',{name:'Pay for Today’s Visit'}).click(); await page.waitForTimeout(600);
  const req=seen.find(s=>s.action==='paylink');
  check('it asks for a link for this visit with their saved number', req?.bookingId==='BK1' && req?.phone==='7325550101', JSON.stringify(req));
  check('they go to Square’s own checkout page', page.url().endsWith('/fake-square-checkout'), page.url());
  check('no page errors', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 2. yesterday's visit is gone; tomorrow's is still upcoming ---- */
{
  const {page,ctx}=await session({saved:[visit('BK_Y',YESTERDAY),visit('BK_L',LATER)]});
  const t=await up(page);
  check('yesterday’s visit is not shown', !/TODAY’S VISIT/i.test(t) && (await page.locator('#card-BK_Y').count())===0, t);
  check('a later visit still offers Pay Ahead, Reschedule, Cancel', /Pay Ahead/i.test(t) && /Reschedule/i.test(t) && /Cancel/i.test(t), t);
  await ctx.close();
}

/* ---- 3. both: today first, then upcoming ---- */
{
  const {page,ctx}=await session({saved:[visit('BK_L',LATER),visit('BK1',STARTED)]});
  const t=await up(page);
  check('today’s visit is listed above the upcoming ones', t.indexOf('TODAY’S VISIT')>-1 && t.indexOf('TODAY’S VISIT')<t.indexOf('YOUR UPCOMING APPOINTMENT'), t);
  await ctx.close();
}

/* ---- 4. arriving early, within the hour ---- */
{
  const {page,ctx}=await session({saved:[visit('BK1',SOON_TODAY)]});
  const t=await up(page);
  check('within the hour they can still pay', await page.getByRole('button',{name:'Pay for Today’s Visit'}).isVisible());
  check('and are told to call or text to change it', /call or text me at \(848\) 230-5995/.test(t), t);
  await ctx.close();
}

/* ---- 5. already paid, already checked out ---- */
{
  let s=await session({saved:[visit('BK1',STARTED,{paid:true})]});
  check('a paid visit shows Paid, no button', /✓ Paid\. Thank you!/.test(await up(s.page)) && (await s.page.getByRole('button',{name:'Pay for Today’s Visit'}).count())===0);
  await s.ctx.close();
  s=await session({saved:[visit('BK1',STARTED)], paylink:[200,{paid:true,atShop:true}]});
  await s.page.getByRole('button',{name:'Pay for Today’s Visit'}).click(); await s.page.waitForTimeout(500);
  const t=await up(s.page);
  check('if Sandy already checked them out, they’re told, and not sent to pay', /all checked out/.test(t) && !s.page.url().includes('fake-square') && (await s.page.getByRole('button',{name:'Pay for Today’s Visit'}).count())===0, t);
  await s.ctx.close();
}

/* ---- 6. if it fails, nothing was charged and they can try again ---- */
{
  const {page,ctx}=await session({saved:[visit('BK1',STARTED)], paylink:[502,{error:'Could not reach the booking calendar'}]});
  const btn=page.getByRole('button',{name:'Pay for Today’s Visit'});
  await btn.click(); await page.waitForTimeout(500);
  const t=await up(page);
  check('a failure says nothing was charged', /Could not reach the booking calendar\. Nothing was charged\./.test(t), t);
  check('and the button works again', await btn.isEnabled());
  await ctx.close();
}

/* ---- 7. back from Square ---- */
{
  const {page,ctx}=await session({saved:[visit('BK1',STARTED)], paid:true, url:PAGE+'?paid=BK1&today=1'});
  await page.waitForTimeout(800);
  const t=await up(page);
  check('back from Square: thanked for today', /you’re all paid\. It was great having you in the chair today\./.test(t), t);
  check('and the visit shows Paid', /✓ Paid\. Thank you!/.test(t), t);
  check('the address bar is tidied', !page.url().includes('paid='), page.url());
  await ctx.close();
}

/* ---- 8. scissorsbysandy.com/pay on a phone that doesn't know the visit ---- */
{
  const found=[{id:'BK9',startAt:STARTED,started:true,minutes:40,services:['3HGRUTGNGEQEQMMRGLW7JYIK'],paid:false,paidAtShop:false}];
  const {page,seen,errs,ctx}=await session({client:false, url:PAGE+'?pay=1', found, viewport:{width:375,height:740}});
  check('/pay opens the find form straight away', await page.locator('#findForm').isVisible());
  check('worded for paying', /Here to pay for today’s visit\? Find your appointment/.test(await page.locator('#findToggle').innerText()));
  if(SHOTS) await page.screenshot({path:SHOTS+'/pay-1-find.png'});
  await page.fill('#fph','7325550101'); await page.fill('#fnm','Pat Example');
  await page.click('#findBtn'); await page.waitForTimeout(900);
  const t=await up(page);
  check('their visit appears, ready to pay', /TODAY’S VISIT/i.test(t) && /The Fresh Fade/.test(t) && /\$50/.test(t), t);
  if(SHOTS) await page.screenshot({path:SHOTS+'/pay-2-card.png'});
  await page.getByRole('button',{name:'Pay for Today’s Visit'}).click(); await page.waitForTimeout(600);
  const req=seen.find(s=>s.action==='paylink');
  check('paying uses the number they just typed', req?.bookingId==='BK9' && req?.phone==='7325550101', JSON.stringify(req));
  check('no page errors on /pay', errs.length===0, errs.join(' | '));
  await ctx.close();
}

/* ---- 9. /pay, nothing today ---- */
{
  const {page,ctx}=await session({client:false, url:PAGE+'?pay=1', found:[]});
  await page.fill('#fph','7325550101'); await page.fill('#fnm','Pat Example');
  await page.click('#findBtn'); await page.waitForTimeout(700);
  check('nothing found: pay in the chair or call', /couldn’t find a visit for today.*pay me in the chair/.test(await page.locator('#findMsg').innerText()));
  await ctx.close();
}
{
  const found=[{id:'BK_L',startAt:LATER,started:false,minutes:40,services:['3HGRUTGNGEQEQMMRGLW7JYIK']}];
  const {page,ctx}=await session({client:false, url:PAGE+'?pay=1', found});
  await page.fill('#fph','7325550101'); await page.fill('#fnm','Pat Example');
  await page.click('#findBtn'); await page.waitForTimeout(700);
  check('only a later visit: says there’s none today, shows the later one', /don’t see a visit for today/.test(await up(page)) && /YOUR UPCOMING APPOINTMENT/.test(await up(page)));
  await ctx.close();
}

/* ---- 10. on small phones nothing spills sideways ---- */
for (const w of [320,375,414]) {
  const {page,ctx}=await session({saved:[visit('BK1',STARTED,{svcNames:['The Ambassador','Ear Waxing'],price:115,min:80}),visit('BK_L',LATER)], viewport:{width:w,height:760}});
  const over=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  const box=await page.getByRole('button',{name:'Pay for Today’s Visit'}).boundingBox();
  check(`${w}px: no sideways scroll, button easy to tap`, over<=0 && box && box.height>=44 && box.x>=0 && box.x+box.width<=w, `over=${over} box=${JSON.stringify(box)}`);
  if(SHOTS) await page.screenshot({path:`${SHOTS}/pay-${w}.png`});
  await ctx.close();
}

await browser.close(); server.close();
console.log(failures?`${failures} check(s) failed`:'all checks pass');
process.exit(failures?1:0);
