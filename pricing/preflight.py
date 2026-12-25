#!/usr/bin/env python3
"""
Scissors by Sandy — pre-deploy preflight.
Every check below exists because something actually went wrong once.
Run before ANY deploy.  Exit 0 = safe to ship.
"""
import json, re, os, sys, html, datetime, struct
from html.parser import HTMLParser

HERE=os.path.dirname(os.path.abspath(__file__))
SITE=os.path.join(HERE,'..','site')
IDX=os.path.join(SITE,'index.html')
P=json.load(open(os.path.join(HERE,'prices.json')))
sys.path.insert(0, HERE)
import booking
# Where bookings go today. Every check below asks this rather than assuming
# Booksy, so the switch can be flipped on cutover day without preflight
# blocking the deploy for doing exactly what it was asked to do.
PROVIDER, SITE_PATH = booking.cfg(P)
ON_BOOKSY = PROVIDER == 'booksy'
def want_href(sv=None): return booking.link(P, sv)[0]
fails=[]; warns=[]; passes=[]
def ok(m): passes.append(m)
def bad(m): fails.append(m)
def warn(m): warns.append(m)

h=open(IDX, encoding='utf-8').read()
svc=[s for c in P['categories'] for s in c['services']]

# ---------- 1. structure ----------
VOID={'img','br','hr','meta','link','input','source','path','svg'}
class V(HTMLParser):
    def __init__(s): super().__init__(); s.st=[]; s.er=[]
    def handle_starttag(s,t,a):
        if t=='svg': s.st.append(t); return
        if t in VOID: return
        s.st.append(t)
    def handle_endtag(s,t):
        if t in VOID and t!='svg': return
        if not s.st: s.er.append(t); return
        if s.st[-1]==t: s.st.pop()
        else: s.er.append(t)
v=V(); v.feed(h)
(ok if not v.st and not v.er else bad)("HTML well-formed" if not v.st and not v.er else f"HTML malformed: unclosed {v.st[:4]} stray {v.er[:4]}")
(ok if h.count('{')==h.count('}') else bad)(f"CSS/JS braces balanced ({h.count('{')})" if h.count('{')==h.count('}') else "braces unbalanced")

# ---------- 2. structured data ----------
blocks=[]
for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
    try: blocks.append(json.loads(m.group(1)))
    except Exception as e: bad(f"schema JSON invalid: {e}")
types=[b.get('@type') for b in blocks]
(ok if 'BarberShop' in types else bad)("BarberShop schema present" if 'BarberShop' in types else "BarberShop schema MISSING")
(ok if 'FAQPage' in types else warn)("FAQPage schema present" if 'FAQPage' in types else "FAQPage schema missing")
bs=next((b for b in blocks if b.get('@type')=='BarberShop'), None)
if bs:
    lo=min(s['price'] for s in svc); hi=max(s['price'] for s in svc)
    want=f"${lo}-${hi}"
    (ok if bs.get('priceRange')==want else bad)(f"priceRange {want}" if bs.get('priceRange')==want else f"priceRange is {bs.get('priceRange')}, should be {want}")
    # Google flags review markup a business puts on its OWN site as a critical
    # "Invalid object type for field <parent_node>" error — LocalBusiness and
    # Organization are ineligible for star snippets from self-serving reviews.
    # Search Console reported exactly this on 2026-10-06.  Never re-add it.
    selfserve=[k for k in ('aggregateRating','review','reviews') if k in bs]
    (ok if not selfserve else bad)("no self-serving review markup on BarberShop"
        if not selfserve else f"SELF-SERVING REVIEW MARKUP on BarberShop: {selfserve} — Google rejects this as a critical Review-snippet error")

    # The schema's map pin shipped 3.5 miles north of the shop (40.4181,-74.2957,
    # up toward Sayreville) and sat there unnoticed until 2026-10-08.  It sent
    # Google a location that contradicted its own Business Profile pin.
    # Canonical point = Google's own place record for Suite 101.
    import math
    PIN=(40.3671664,-74.3027377); PLACE_ID="ChIJv508gQTPw4kRJdMmGQk01zw"
    g=bs.get('geo') or {}
    try:
        glat,glon=float(g['latitude']),float(g['longitude'])
        p1,p2=math.radians(glat),math.radians(PIN[0])
        a=(math.sin((p2-p1)/2)**2+math.cos(p1)*math.cos(p2)*math.sin(math.radians(PIN[1]-glon)/2)**2)
        off=2*6371000*math.asin(math.sqrt(a))
        (ok if off<=150 else bad)(f"geo pin on the shop ({off:.0f} m from Google's pin)" if off<=150
            else f"GEO PIN WRONG: {glat},{glon} is {off/1609:.1f} miles from the shop — Google's pin is {PIN[0]},{PIN[1]}")
    except (KeyError,TypeError,ValueError):
        bad("geo coordinates missing or unreadable in BarberShop schema")
    hm=str(bs.get('hasMap',''))
    (ok if PLACE_ID in hm else bad)("hasMap points at the shop's Google place" if PLACE_ID in hm
        else f"hasMap does not carry the shop's place id {PLACE_ID}")
    pc=str((bs.get('address') or {}).get('postalCode',''))
    (ok if pc=='08857' else bad)("postal code 08857" if pc=='08857' else f"postal code is '{pc}', should be 08857")

# ---------- 3. prices on page match the source file ----------
page_prices=re.findall(r'<span class="item-price">\$(\d+)</span>', h)
file_prices=[str(s['price']) for s in svc]
(ok if page_prices==file_prices else bad)(f"all {len(svc)} prices match prices.json" if page_prices==file_prices else f"PRICE MISMATCH page={page_prices} file={file_prices}")

# ---------- 4. deep links (this one shipped broken once) ----------
ids=[s['variantId'] for s in svc if s.get('variantId')]
missing=[s['name'] for s in svc if not s.get('variantId')]
if ON_BOOKSY:
    found=re.findall(r'variantId=(\d+)', h)
    (ok if not missing else warn)("every service has a variantId" if not missing else f"no variantId: {missing}")
    (ok if len(set(found))==len(set(ids)) else bad)(f"{len(set(found))} unique deep links in markup" if len(set(found))==len(set(ids)) else f"deep links {len(set(found))} vs {len(set(ids))} expected")
else:
    want={s['id'] for s in svc}
    found=set(re.findall(re.escape(SITE_PATH)+r'\?service=([a-z0-9]+)', h))
    (ok if found==want else bad)(f"{len(found)} services deep link into the booking page"
        if found==want else f"booking page deep links wrong: missing={sorted(want-found)} unexpected={sorted(found-want)}")
# the in-page SERVICE_IDS map silently overwrote hrefs once — it must agree
m=re.search(r'var SERVICE_IDS = \{(.*?)\};', h, re.S) if ON_BOOKSY else None
if not ON_BOOKSY:
    ok("SERVICE_IDS map cleared — the page no longer rewrites links to Booksy")
elif m:
    mapped=dict(re.findall(r'"([^"]+)":"(\d+)"', m.group(1)))
    expect={s['id']:s['variantId'] for s in svc if s.get('variantId')}
    (ok if mapped==expect else bad)("in-page SERVICE_IDS map matches prices.json"
        if mapped==expect else f"SERVICE_IDS map STALE — it overwrites hrefs on load. diff={set(expect.items())^set(mapped.items())}")
else: warn("no SERVICE_IDS map found (fine if the script was removed)")

# The schema's ReserveAction is the booking link Google itself follows, and it is
# rewritten from the provider switch rather than by hand. Nothing checked it, so a
# rewrite that silently failed would leave Google sending people to Booksy on the
# morning after the cutover, with every visible link already moved. This is the
# same shape of bug as the stale SERVICE_IDS map above, which did ship once.
_ra = re.search(r'"@type":\s*"ReserveAction",\s*\n\s*"target":\s*"([^"]*)"', h)
if not _ra:
    bad("no ReserveAction in the shop schema — Google has no booking link to follow")
elif ON_BOOKSY:
    (ok if 'booksy.com' in _ra.group(1) else bad)(
        "schema ReserveAction points at Booksy, matching the booking switch"
        if 'booksy.com' in _ra.group(1)
        else f"schema ReserveAction is {_ra.group(1)} but the switch still says Booksy")
else:
    want_ra = 'https://scissorsbysandy.com' + P.get('booking',{}).get('site_path','/book.html')
    (ok if _ra.group(1)==want_ra else bad)(
        "schema ReserveAction points at the site's own booking page"
        if _ra.group(1)==want_ra
        else f"schema ReserveAction is {_ra.group(1)}, not {want_ra} — Google would still send people to the old booking page")

# ---------- 5. analytics ----------
(ok if 'G-XXXXXXXXXX' not in h else bad)("no GA4 placeholder" if 'G-XXXXXXXXXX' not in h else "GA4 PLACEHOLDER still present")
(ok if re.search(r'G-[A-Z0-9]{8,}', h) else warn)("GA4 measurement id present" if re.search(r'G-[A-Z0-9]{8,}', h) else "no GA4 id")

# ---------- 5b. gallery styling must survive ----------
# The #suite / .gallery rules are deliberately kept with NO markup using them,
# ready for the professional photos.  They look like dead code and have already
# been nearly stripped once.  The user asked on 2026-10-06 that they be kept.
for sel in ['#suite{', '.gallery{', '.gallery img{']:
    if sel not in h: bad(f"gallery styling removed: {sel} — the user asked to keep it for the new photos")
if all(s_ in h for s_ in ['#suite{', '.gallery{', '.gallery img{']):
    ok("gallery styling preserved for the new photos")

# ---------- 6. stale copy ----------
STALE=['Gift Cards','Groom & Relax','The Statesman beard trim','Back to School','G-XXXXXXXXXX']
for s_ in STALE:
    if s_ in h: bad(f"stale text on page: '{s_}'")
if not any(s_ in h for s_ in STALE): ok("no known stale strings")
for s in svc:
    n=html.unescape(s['name'])
    if n not in html.unescape(h): bad(f"service missing from page: {n}")

# ---------- 7. sitemap freshness ----------
sp=os.path.join(SITE,'sitemap.xml')
if os.path.exists(sp):
    sm=open(sp).read()
    lm=re.search(r'<lastmod>([\d-]+)</lastmod>', sm)
    if lm:
        age=(datetime.date.today()-datetime.date.fromisoformat(lm.group(1))).days
        (ok if age<=1 else bad)(f"sitemap lastmod is current ({lm.group(1)})" if age<=1
             else f"sitemap lastmod {lm.group(1)} is {age} days old — crawlers will skip the update")
else: bad("sitemap.xml missing")

# ---------- 8. required files ----------
need=['index.html','sitemap.xml','robots.txt','_headers','og-image.jpg',
      'favicon-32.png','favicon-192.png','apple-touch-icon.png',
      'sbs-emblem.png','sbs-emblem.webp','barber-pole.png','barber-pole.webp','barber-pole-sm.webp',
      'sandy-mordan.jpg','sandy-mordan.webp',
      'fonts/cormorant-garamond-latin.woff2','fonts/jost-latin.woff2','404.html','llms.txt',
      'gift-certificate-majesty.webp','gift-certificate-executive.webp','gift-certificate-sovereign.webp',
      'gift-certificate-majesty-720.webp','gift-certificate-executive-720.webp','gift-certificate-sovereign-720.webp',
      'gift-certificate-amount.webp','gift-certificate-amount-720.webp',
      'gift-video-poster.webp','favicon.ico','book.html','manifest.webmanifest','sw.js']
for f in need:
    if not os.path.exists(os.path.join(SITE,f)): bad(f"missing file: {f}")
if all(os.path.exists(os.path.join(SITE,f)) for f in need): ok(f"all {len(need)} deploy files present")

# ---------- 8b. one address per page ----------
# Netlify's Pretty URLs rewrote every /book.html link in the served pages to
# /book while the canonical, sitemap and emails said /book.html, so Google saw
# two copies and treated the real one as an orphan (live crawl, 27 Nov 2026).
_toml=open(os.path.join(SITE,'..','netlify.toml'),encoding='utf-8').read()
if re.search(r'\[build\.processing\.html\][^\[]*pretty_urls\s*=\s*false',_toml):
    ok("Netlify serves links exactly as written (Pretty URLs off), so each page has one address")
else:
    bad("netlify.toml must set [build.processing.html] pretty_urls = false, or Netlify rewrites /book.html links to /book and splits the booking page in two")
# /book with no .html also answers with the booking page. Without a redirect
# Google keeps it as a second address (Search Console showed both, Dec 2026).
if re.search(r'from\s*=\s*"/book"\s*\n\s*to\s*=\s*"/book\.html"\s*\n\s*status\s*=\s*301\s*\n\s*force\s*=\s*true',_toml):
    ok("/book redirects to /book.html, so the booking page has one address")
else:
    bad("netlify.toml must 301 /book to /book.html (force = true), or Google indexes the booking page twice")
# Every page a person can land on carries the shop's icon. Without one the
# browser asks for /favicon.ico on its own, and search results show a blank.
_noicon=[f for f in ['index.html','book.html','404.html']+[d+'/index.html' for d in sorted(os.listdir(SITE))
         if os.path.isfile(os.path.join(SITE,d,'index.html')) and d!='text']
         if 'rel="icon"' not in open(os.path.join(SITE,f),encoding='utf-8').read()]
if _noicon: bad("no site icon on: "+", ".join(_noicon))
else: ok("every public page names the site icon, and /favicon.ico exists for browsers that ask anyway")

# ---------- 9. package arithmetic ----------
byid={s['id']:s for s in svc}
for s in svc:
    if 'components' in s:
        comp=sum(byid[x]['price'] for x in s['components'])
        if comp-s['price']!=s['save']: bad(f"{s['name']}: save ${s['save']} but components-price = ${comp-s['price']}")
        mins=sum(byid[x]['minutes'] for x in s['components'])
        if mins!=s['minutes']: bad(f"{s['name']}: {s['minutes']}min but components total {mins}min")
if not any('components' in s for s in svc) or not [f for f in fails if 'save $' in f or 'min but' in f]:
    ok("package savings and durations reconcile")

# ---------- 10. menu order and per-service booking links (added 2026-10-08) ----------
# Parse the rendered menu category by category, item by item.
U=html.unescape
menu=h[h.find('<div class="menu">'):h.find('</section>',h.find('<div class="menu">'))]
cats=[(U(m.group(1)),m.start()) for m in re.finditer(r'<h3>(.*?)</h3>',menu)]
want_cats=[U(c['name']) for c in P['categories']]
(ok if [c for c,_ in cats]==want_cats else bad)(
    f"menu categories in prices.json order, starting with {want_cats[0]}" if [c for c,_ in cats]==want_cats
    else f"MENU ORDER WRONG: page {[c for c,_ in cats]} vs prices.json {want_cats}")
# Luis's rule (2026-10-08): haircuts open the menu, and every category reads high to low
(ok if want_cats and want_cats[0]=='Precision Haircuts' else bad)(
    "Precision Haircuts is the first category" if want_cats and want_cats[0]=='Precision Haircuts'
    else f"first category is {want_cats[:1]}, should be Precision Haircuts")
unsorted=[U(c['name']) for c in P['categories'] if [s['price'] for s in c['services']]!=sorted([s['price'] for s in c['services']],reverse=True)]
(ok if not unsorted else bad)("every category lists prices high to low" if not unsorted else f"not high-to-low: {unsorted}")
# Each item's OWN button must carry its own service id and variantId. The older check
# compared sets, so two swapped links (Executive opening Signature) would have passed.
byname={U(s['name']):s for s in svc}
wrong=[]
for blk in menu.split('<div class="item">')[1:]:
    n=re.search(r'<span class="item-name">(.*?)</span>',blk); a=re.search(r'<a class="book-link"[^>]*>',blk)
    if not n or not a: wrong.append("unparseable item"); continue
    s=byname.get(U(n.group(1)))
    ds=re.search(r'data-service="([^"]+)"',a.group(0)); hr=re.search(r'href="([^"]*)"',a.group(0))
    if not s: wrong.append(f"{U(n.group(1))}: not in prices.json"); continue
    if not ds or ds.group(1)!=s['id'] or not hr or hr.group(1)!=want_href(s):
        wrong.append(f"{s['name']}: button points at {hr and hr.group(1)}, should be {want_href(s)}")
(ok if not wrong and len(byname)==len(svc) else bad)(f"each of the {len(svc)} Book buttons opens its own service" if not wrong
    else f"BOOK BUTTON MISMATCH: {wrong}")
# Reuzel is haircuts only (Luis, 2026-10-08): never let it drift near shaves or the facial
hs=h.find('<h3>Precision Haircuts</h3>'); he=h.find('<h3>',hs+5) if hs>=0 else -1
reu=[m.start() for m in re.finditer('Reuzel',h)]
inside=[x for x in reu if hs>=0 and hs<x<he]
(ok if reu and len(inside)==len(reu) else bad)("Reuzel mentioned only within Precision Haircuts" if reu and len(inside)==len(reu)
    else ("Reuzel line missing from Precision Haircuts" if not reu else "REUZEL mentioned outside Precision Haircuts — shave and facial products are not Reuzel"))

# ---------- 11. Booksy must open in a new tab, never inside the page ----------
# An on-site iframe trapped clients in endless Booksy registration loops (browsers block
# third-party cookies in frames). All booking links open booksy.com in a new tab.
(ok if not re.search(r'<iframe[^>]*booksy',h,re.I) else bad)("no Booksy iframe" if not re.search(r'<iframe[^>]*booksy',h,re.I)
    else "BOOKSY IFRAME on the page — this caused the registration loop; open in a new tab instead")
if ON_BOOKSY:
    bl=re.findall(r'<a [^>]*href="https://booksy\.com[^"]*"[^>]*>',h)
    nt=[x[:60] for x in bl if 'target="_blank"' not in x or 'noopener' not in x]
    (ok if bl and not nt else bad)(f"all {len(bl)} Booksy links open in a new tab" if bl and not nt else f"Booksy link not opening in a new tab: {nt}")
    prof=P['booksy']['profile_url']
    badprof=[u for u in re.findall(r'href="(https://booksy\.com/en-us/[^"]+)"',h) if u!=prof]
    (ok if not badprof else bad)("general Book links all point at the Booksy profile" if not badprof else f"unexpected Booksy profile URL: {badprof}")
else:
    # After the cutover a single surviving Booksy link sends a client to a
    # calendar nobody is watching, so none may remain anywhere on the site.
    left=[]
    for dp,_d,fs in os.walk(SITE):
        for fn in fs:
            if fn.endswith(('.html','.txt','.xml','.webmanifest')):
                g=open(os.path.join(dp,fn),encoding='utf-8',errors='ignore').read()
                if re.search(r'href="[^"]*booksy\.com',g) or 'booksy.com' in g:
                    left.append(os.path.relpath(os.path.join(dp,fn),SITE))
    (ok if not left else bad)("no Booksy links anywhere on the site" if not left
        else f"BOOKSY LINKS STILL LIVE after the cutover: {sorted(set(left))}")
    tabbed=[x[:70] for x in re.findall(r'<a [^>]*data-booksy[^>]*>',h) if 'target=' in x]
    (ok if not tabbed else bad)("booking links stay in the same tab" if not tabbed
        else f"booking page opened in a new tab: {tabbed}")

# ---------- 12. what Google reads must match what visitors see ----------
# Google requires FAQ and hours markup to match the visible page; a mismatch can cost
# the rich result. The gift-certificate answer had drifted (straight vs curly quotes).
def norm(t): return re.sub(r'\s+',' ',U(re.sub(r'<[^>]+>','',t))).strip()
vis=dict((norm(q),norm(a)) for q,a in re.findall(r'<summary>(.*?)</summary>\s*<p>(.*?)</p>',h,re.S))
fq=next((b for b in blocks if b.get('@type')=='FAQPage'),{})
sch={norm(q['name']):norm(q['acceptedAnswer']['text']) for q in fq.get('mainEntity',[])}
diff=[q for q in set(vis)|set(sch) if vis.get(q)!=sch.get(q)]
(ok if not diff else bad)(f"FAQ schema matches the {len(vis)} visible answers word for word" if not diff else f"FAQ SCHEMA DIFFERS from the page: {diff}")
canc=next((a for q,a in vis.items() if 'cancel' in q.lower()),'')
pen=re.findall(r'\b(charge[ds]?|fee|fees|penalt\w*|deposit)\b',canc,re.I)
(ok if canc and not pen else bad)("cancellation answer is a courtesy request, no fees" if canc and not pen
    else ("cancellation FAQ missing" if not canc else f"CANCELLATION FAQ mentions {pen} — policy is courtesy only, no fees (Luis, 2026-10-08)"))
if bs:
    DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
    def t12(x):
        hh,mm=map(int,x.split(':')); return f"{(hh-1)%12+1}{':%02d'%mm if mm else ''} {'AM' if hh<12 else 'PM'}"
    shown={}
    for d,txt in re.findall(r'(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday): ([^<]+)',h): shown.setdefault(d,txt.strip())
    sched={}
    for o in bs.get('openingHoursSpecification',[]):
        for d in ([o['dayOfWeek']] if isinstance(o['dayOfWeek'],str) else o['dayOfWeek']):
            sched[d]='Closed' if o['opens']==o['closes']=='00:00' else f"{t12(o['opens'])} – {t12(o['closes'])}"
    hd=[f"{d}: page '{shown.get(d)}' vs schema '{sched.get(d)}'" for d in DAYS if shown.get(d)!=sched.get(d)]
    (ok if not hd else bad)("hours on the page match the schema for all 7 days" if not hd else f"HOURS MISMATCH: {hd}")

# ---------- 13. links, anchors, directions ----------
ids=re.findall(r'\sid="([^"]+)"',h)
dups=sorted({i for i in ids if ids.count(i)>1})
dead=sorted({a for a in re.findall(r'href="#([^"]+)"',h) if a not in ids})
(ok if not dups and not dead else bad)("in-page anchors all resolve, no duplicate ids" if not dups and not dead
    else f"anchor problems: dead {dead} duplicate {dups}")
blank=[x[:70] for x in re.findall(r'<a [^>]*target="_blank"[^>]*>',h) if 'noopener' not in x]
(ok if not blank else bad)("every new-tab link has rel=noopener" if not blank else f"new-tab links missing noopener: {blank}")
dirs=re.findall(r'href="(https://www\.google\.com/maps[^"]+)"',h)
(ok if dirs and all(PLACE_ID in d for d in dirs) else bad)("Get Directions opens the shop's own Google listing" if dirs and all(PLACE_ID in d for d in dirs)
    else f"directions link not tied to place id {PLACE_ID}: {dirs}")

# ---------- 14. images and caching ----------
hero=h[h.find('<header'):h.find('</header>')]
lazyhero=re.findall(r'<img[^>]*loading="lazy"[^>]*>',hero)
(ok if not lazyhero else bad)("no lazy-loading on the first-screen images" if not lazyhero else "hero image is lazy-loaded — it's above the fold, load it immediately")
noalt=[m for m in re.findall(r'<img [^>]*>',h) if ' alt=' not in m]
(ok if not noalt else bad)("every image has alt text" if not noalt else f"images missing alt: {noalt}")
hp=os.path.join(SITE,'_headers')
if os.path.exists(hp):
    hd_='\n'.join(l for l in open(hp).read().splitlines() if not l.lstrip().startswith('#'))
    (ok if 'immutable' not in hd_.lower() else bad)("no year-long 'immutable' caching on reusable image names" if 'immutable' not in hd_.lower()
        else "_headers marks images immutable — replaced photos (same filename) would stay stale for a year")
    rules=re.split(r'^(?=/)',hd_,flags=re.M)
    cc=[r.splitlines()[0] for r in rules if re.search(r'^\s+cache-control',r,re.I|re.M)]
    def covers(a,b):  # could one path pattern match the same file as another?
        ra=re.escape(a).replace(r'\*','.*'); return re.fullmatch(ra,b.replace('*','x')) or re.fullmatch(re.escape(b).replace(r'\*','.*'),a.replace('*','x'))
    ov=[(a,b) for i,a in enumerate(cc) for b in cc[i+1:] if covers(a,b)]
    (ok if not ov else bad)("only one Cache-Control rule can match any file" if not ov
        else f"overlapping Cache-Control rules {ov} — Netlify merges them into one doubled header")

# ---------- 15. service pages (added 2026-10-31) ----------
# Pages built by build_pages.py. Each one repeats prices, Booksy links and FAQ
# answers, so each gets the same scrutiny as the homepage. A price change that
# skipped build.py would leave a page quoting the old price: that fails here.
PAGES=['haircuts','kids-haircuts','hot-towel-shaves','facials-and-treatments','weddings','meet-sandy']
smx=open(os.path.join(SITE,'sitemap.xml')).read() if os.path.exists(os.path.join(SITE,'sitemap.xml')) else ''
titles={}; descs={}
for slug in PAGES:
    fp=os.path.join(SITE,slug,'index.html')
    if not os.path.exists(fp): bad(f"{slug}: page missing — run build.py"); continue
    g=open(fp,encoding='utf-8').read(); url=f"https://scissorsbysandy.com/{slug}/"; pf=[]
    vv=V(); vv.feed(g)
    if vv.st or vv.er: pf.append(f"HTML malformed {vv.st[:3]} {vv.er[:3]}")
    if f'<link rel="canonical" href="{url}">' not in g: pf.append("canonical missing or wrong")
    if f"<loc>{url}</loc>" not in smx: pf.append("not in sitemap.xml")
    if f'href="/{slug}/"' not in h: pf.append("homepage does not link to it")
    t=re.search(r'<title>(.*?)</title>',g); dsc=re.search(r'<meta name="description" content="([^"]+)"',g)
    if not t or not dsc: pf.append("title or description missing")
    else: titles[slug]=t.group(1); descs[slug]=dsc.group(1)
    if len(re.findall(r'<h1[ >]',g))!=1: pf.append("needs exactly one h1")
    # every priced item: right price, right duration, right Booksy button
    for blk in g.split('<div class="item">')[1:]:
        n=re.search(r'<span class="item-name">(.*?)</span>',blk); pr=re.search(r'<span class="item-price">\$(\d+)</span>',blk)
        du=re.search(r'<p class="item-dur">(\d+) min',blk); a=re.search(r'<a class="book-link"[^>]*>',blk)
        sv=byname.get(U(n.group(1))) if n else None
        if not sv: pf.append(f"unknown service {n and U(n.group(1))}"); continue
        if not pr or int(pr.group(1))!=sv['price']: pf.append(f"{sv['name']} shows ${pr and pr.group(1)}, prices.json says ${sv['price']}")
        if not du or int(du.group(1))!=sv['minutes']: pf.append(f"{sv['name']} duration wrong")
        ds=re.search(r'data-service="([^"]+)"',a.group(0)) if a else None; hr=re.search(r'href="([^"]*)"',a.group(0)) if a else None
        if not ds or ds.group(1)!=sv['id'] or not hr or hr.group(1)!=want_href(sv): pf.append(f"{sv['name']} Book button opens the wrong service")
    if slug!='meet-sandy' and '<div class="item">' not in g: pf.append("no services listed")
    # booking safety, same rules as the homepage
    if re.search(r'<iframe[^>]*booksy',g,re.I): pf.append("Booksy iframe")
    if [x for x in re.findall(r'<a [^>]*target="_blank"[^>]*>',g) if 'noopener' not in x]: pf.append("new-tab link without noopener")
    if ON_BOOKSY:
        if [x for x in re.findall(r'<a [^>]*href="https://booksy\.com[^"]*"[^>]*>',g) if 'target="_blank"' not in x]: pf.append("Booksy link not opening in a new tab")
    elif 'booksy.com' in g: pf.append("still links to Booksy after the cutover")
    # what Google reads must match what visitors see
    gb=[]
    for m_ in re.finditer(r'<script type="application/ld\+json">(.*?)</script>',g,re.S):
        try: gb.append(json.loads(m_.group(1)))
        except Exception as e: pf.append(f"schema JSON invalid: {e}")
    gv=dict((norm(q),norm(a_)) for q,a_ in re.findall(r'<summary>(.*?)</summary>\s*<p>(.*?)</p>',g,re.S))
    gf=next((b for b in gb if b.get('@type')=='FAQPage'),{})
    gs={norm(q['name']):norm(q['acceptedAnswer']['text']) for q in gf.get('mainEntity',[])}
    if not gv or gv!=gs: pf.append("FAQ schema differs from the visible answers")
    if any(k in json.dumps(gb) for k in ('aggregateRating','"review"')): pf.append("self-serving review markup")
    for b_ in gb:
        for o in b_.get('offers',[]):
            sv=byname.get(o['name'])
            if not sv or str(sv['price'])!=o['price']: pf.append(f"schema offer {o['name']} ${o['price']} disagrees with prices.json")
    # house rules for copy
    if slug!='haircuts' and 'Reuzel' in g: pf.append("mentions Reuzel — shave and facial products are not Reuzel")
    if re.search(r'extraction',g,re.I): pf.append("says 'extraction' — the facial copy says deep pore cleanse")
    if re.search(r'\b\d+\s+(Google\s+)?reviews\b',re.sub(r'<[^>]+>','',g),re.I): pf.append("shows a review count — say 'Rated 5.0 stars on Google'")
    if slug!='meet-sandy' and ('25+' in g or '25 years' in g): pf.append("repeats Sandy's years outside Meet Sandy")
    if 'G-76DN6KF3WB' not in g: pf.append("analytics missing")
    if 'Trouble booking online?' not in g: pf.append("booking-help line missing")
    # hours must be the homepage's hours
    hh=re.search(r'<h3 class="visit-h">Hours</h3>\s*<p>(.*?)</p>',h,re.S); gh=re.search(r'<h3 class="visit-h">Hours</h3>\s*<p>(.*?)</p>',g,re.S)
    if not hh or not gh or hh.group(1)!=gh.group(1): pf.append("hours differ from the homepage")
    # wedding prices are written on the homepage, not in prices.json: they must agree
    if slug=='weddings':
        hw=re.search(r'<div class="wed-grid">.*?<div class="wed-know">',h,re.S)
        if not hw or hw.group(0).split('<div class="wed-know">')[0].strip() not in g: pf.append("wedding packages differ from the homepage")
        for amt in ['$250','$595','$110','50% deposit','7 days']:
            if amt not in g or amt not in h: pf.append(f"wedding term {amt} missing on one of the two pages")
    for x in pf: bad(f"{slug}: {x}")
    if not pf: ok(f"/{slug}/ prices, Book buttons, FAQ schema, hours and house rules all check out")
dupT=[k for k in titles if list(titles.values()).count(titles[k])>1]; dupD=[k for k in descs if list(descs.values()).count(descs[k])>1]
(ok if not dupT and not dupD else bad)("every service page has its own title and description" if not dupT and not dupD else f"duplicate titles/descriptions: {dupT+dupD}")

# ---------- 16. home-screen install + IndexNow (added 2026-10-31) ----------
# The site installs to a phone's home screen like an app. If the manifest or an icon
# goes missing, phones quietly fall back to a blurry screenshot icon. IndexNow tells
# Bing (and ChatGPT search, which draws on Bing) about changed pages; it needs its
# key file at the site root.
mp=os.path.join(SITE,'manifest.webmanifest'); hp_=[]
try:
    mf=json.load(open(mp))
    for k in ('name','short_name','start_url','display','icons'):
        if not mf.get(k): hp_.append(f"manifest missing {k}")
    for ic in mf.get('icons',[]):
        if not os.path.exists(os.path.join(SITE,ic['src'].lstrip('/'))): hp_.append(f"icon file missing: {ic['src']}")
    if not any(ic.get('purpose')=='maskable' for ic in mf.get('icons',[])): hp_.append("no maskable icon (Android crops it badly)")
    for sc in mf.get('shortcuts',[]):
        if not sc['url'].startswith('/'): hp_.append(f"shortcut leaves the site: {sc['url']}")
except Exception as e: hp_.append(f"manifest unreadable: {e}")
pages_all=[('home',h)]+[(sl,open(os.path.join(SITE,sl,'index.html'),encoding='utf-8').read()) for sl in PAGES if os.path.exists(os.path.join(SITE,sl,'index.html'))]
for nm,pg in pages_all:
    if '<link rel="manifest" href="/manifest.webmanifest">' not in pg: hp_.append(f"{nm}: no manifest link")
keys=[f for f in os.listdir(SITE) if re.fullmatch(r'[0-9a-f]{32}\.txt',f)]
if not keys: hp_.append("IndexNow key file missing from the site root")
for f in keys:
    if open(os.path.join(SITE,f)).read().strip()!=f[:-4]: hp_.append(f"IndexNow key file {f} has the wrong contents")
for x in hp_: bad(x)
if not hp_: ok("home-screen install (manifest, icons) and IndexNow key are in place")

# ---------- 17. search and speed (added 2026-11-11) ----------
# The SEO and speed overhaul of 2026-11-11, written down as rules so none of it
# quietly comes undone. Before it, Google's own test (PageSpeed, phone) scored the
# homepage 83/100 for speed with a 4.4 s largest paint, because:
#   - a Google Fonts stylesheet held up the first paint by ~750 ms,
#   - the two first-screen images were 2 to 3 times heavier than they needed to be,
#   - the 178 KB analytics library downloaded alongside the first screen.
# And on the search side the homepage title and H1 never said "barber shop" or
# "Old Bridge", and three of the four service pages were not in Google's index.
BASE='https://scissorsbysandy.com'
def rd(*parts):
    fp=os.path.join(SITE,*parts)
    return open(fp,encoding='utf-8').read() if os.path.exists(fp) else ''
INFO=['gift-certificates']   # generated pages that are not service menus
indexable=[('home',h,BASE+'/')]+[(sl,rd(sl,'index.html'),f"{BASE}/{sl}/") for sl in PAGES+INFO]
# While bookings go to Booksy the booking page is a private rehearsal, so it is not
# one of the site's indexable pages. The moment the provider flips it becomes the
# page that takes the money, and every check below has to cover it — including the
# sitemap, which must list it then and must NOT list it now. Deriving this from the
# switch is what keeps the cutover one line instead of sixty-two edits.
if not ON_BOOKSY: indexable.append(('book', rd('book.html'), BASE+'/book.html'))
p404=rd('404.html')
every=indexable+[('404',p404,None)]

# 17a. what Google shows in results: one clear title and description per page
sf=[]; seenT={}; seenD={}
for nm,pg,url in indexable:
    t=re.search(r'<title>(.*?)</title>',pg,re.S); d=re.search(r'<meta name="description" content="([^"]*)"',pg)
    tt=U(t.group(1)).strip() if t else ''; dd=U(d.group(1)).strip() if d else ''
    if not tt: sf.append(f"{nm}: no title")
    elif len(tt)>60: sf.append(f"{nm}: title is {len(tt)} characters, Google cuts it off after about 60: '{tt}'")
    if not dd: sf.append(f"{nm}: no meta description")
    elif not 70<=len(dd)<=160: sf.append(f"{nm}: description is {len(dd)} characters, keep it between 70 and 160")
    if tt in seenT: sf.append(f"{nm}: same title as {seenT[tt]}")
    if dd in seenD: sf.append(f"{nm}: same description as {seenD[dd]}")
    seenT[tt]=nm; seenD[dd]=nm
    if 'Old Bridge' not in tt: sf.append(f"{nm}: title does not say Old Bridge")
    if len(re.findall(r'<h1[ >]',pg))!=1: sf.append(f"{nm}: needs exactly one h1")
    if len(re.findall(r'<main[ >]',pg))!=1 or pg.count('</main>')!=1: sf.append(f"{nm}: needs exactly one <main> landmark")
    if f'<link rel="canonical" href="{url}">' not in pg: sf.append(f"{nm}: canonical should be {url}")
    if re.search(r'<meta name="robots"[^>]*noindex',pg,re.I): sf.append(f"{nm}: carries a noindex tag, Google would drop the page")
    if '<meta property="og:image" content="https://scissorsbysandy.com/og-image.jpg">' not in pg: sf.append(f"{nm}: no og:image (link previews would be blank)")
    if '<html lang="en">' not in pg: sf.append(f"{nm}: <html> has no lang")
h1=norm(re.search(r'<h1[^>]*>(.*?)</h1>',h,re.S).group(1)) if re.search(r'<h1[^>]*>(.*?)</h1>',h,re.S) else ''
ht=U(re.search(r'<title>(.*?)</title>',h).group(1))
if not ('Scissors by Sandy' in h1 and 'Old Bridge' in h1 and re.search(r'barber',h1,re.I)):
    sf.append(f"homepage h1 must name the shop, say barber, and say Old Bridge; it reads '{h1}'")
if not re.search(r'barber ?shop',ht,re.I): sf.append(f"homepage title must contain 'Barber Shop' (what people search): '{ht}'")
for x in sf: bad(x)
if not sf: ok(f"titles, descriptions, h1, <main> and canonical are right on all {len(indexable)} pages")

# 17a-bis. the client quotes fill their grid (added 2026-11-19)
# The grid is three across, two on a tablet and one on a phone. Any count that
# does not divide by six leaves a card stranded on the last row. A seventh was
# added once and looked right on a desktop while sitting at half width, with
# two words to a line, on the phones most clients actually use.
nq = len(re.findall(r'<div class="quote">', h))
if nq == 0: bad("the homepage has no client quotes")
elif nq % 6: bad(f"the homepage shows {nq} client quotes; it needs a multiple of 6 "
                 f"(6, 12, ...) or the last row has a gap at some screen width")
else: ok(f"{nq} client quotes, which fills the grid at every width")

# 17b. structured data ties the pages together: one shop, one @id
sd=[]
if bs:
    if bs.get('@id')!=BASE+'/#barbershop': sd.append("BarberShop schema needs @id https://scissorsbysandy.com/#barbershop (the service pages point at it)")
    if bs.get('url')!=BASE+'/': sd.append(f"BarberShop url should match the canonical {BASE}/")
    for im in ([bs.get('logo')] if bs.get('logo') else [])+list(bs.get('image') or []):
        if not os.path.exists(os.path.join(SITE,im.replace(BASE+'/',''))): sd.append(f"schema image missing from the site: {im}")
ws=next((x for x in blocks if x.get('@type')=='WebSite'),None)
if not ws or ws.get('name')!='Scissors by Sandy' or ws.get('url')!=BASE+'/': sd.append("WebSite schema missing (it tells Google the site's name)")
for nm,pg,url in indexable[1:]:
    if nm=='book': continue   # a checkout flow, not a service menu page
    gb=[json.loads(m_.group(1)) for m_ in re.finditer(r'<script type="application/ld\+json">(.*?)</script>',pg,re.S)]
    sv_=next((x for x in gb if x.get('@type')=='Service'),None); bc=next((x for x in gb if x.get('@type')=='BreadcrumbList'),None)
    if nm=='meet-sandy':   # a page about Sandy: AboutPage > Person > worksFor the shop, not a Service
        ab=next((x for x in gb if x.get('@type')=='AboutPage'),{}); who=ab.get('mainEntity') or {}
        if who.get('@type')!='Person' or (who.get('worksFor') or {}).get('@id')!=BASE+'/#barbershop': sd.append("meet-sandy: AboutPage schema does not tie Sandy to the shop's @id")
    elif not sv_ or (sv_.get('provider') or {}).get('@id')!=BASE+'/#barbershop': sd.append(f"{nm}: Service schema does not point at the shop's @id")
    if not bc or bc['itemListElement'][-1].get('item')!=url: sd.append(f"{nm}: breadcrumb schema missing or wrong")
for x in sd: bad(x)
if not sd: ok("schema: shop @id, WebSite name, and every service page linked back to the shop")

# 17b-bis. the generated pages are actually in step with the homepage (added 2026-11-19)
# build_pages.py copies the homepage's stylesheet and footer into every generated
# page, so one edit is meant to reach all of them. If that script stops part way
# the pages silently keep yesterday's footer and nobody notices. It did exactly
# that: a service page quoted a review that had been taken off the homepage, the
# script exited 1, and seven pages shipped with a footer missing a social icon.
st=[]
hcss=re.search(r'<style>(.*?)</style>', h, re.S)
hfoot=re.search(r'(<footer>.*?</footer>)', h, re.S)
if not hcss or not hfoot: st.append("homepage has no <style> block or no <footer> to copy from")
else:
    want_foot=hfoot.group(1).replace('href="#top"','href="/"')
    for nm,pg,_u in every[1:]:
        if nm=='book': continue              # hand-written, not generated from the homepage
        pcss=re.search(r'<style>(.*?)</style>', pg, re.S)
        if not pcss or hcss.group(1) not in pcss.group(1):
            st.append(f"{nm}: stylesheet is out of step with the homepage; run build_pages.py")
        if want_foot not in pg:
            st.append(f"{nm}: footer is out of step with the homepage; run build_pages.py")
for x in st: bad(x)
if not st: ok(f"all {len(every)-1} generated pages carry the homepage's current stylesheet and footer")

# 17c. fonts come from this site, and nothing outside it may hold up the first paint
sp_=[]
for nm,pg,url in every:
    head=pg[:pg.find('</head>')]
    if re.search(r'fonts\.(googleapis|gstatic)\.com',pg): sp_.append(f"{nm}: loads fonts from Google again (it cost ~750 ms before the first paint)")
    for f_ in ('/fonts/cormorant-garamond-latin.woff2','/fonts/jost-latin.woff2'):
        pl=f'<link rel="preload" href="%s" as="font" type="font/woff2" crossorigin>'
        if pl%f_ not in head and pl%f_.lstrip('/') not in head: sp_.append(f"{nm}: font not preloaded: {f_}")
        if f"url({f_})" not in pg and f"url({f_.lstrip('/')})" not in pg: sp_.append(f"{nm}: @font-face for {f_} missing")
    if 'font-display:swap' not in pg: sp_.append(f"{nm}: fonts need font-display:swap so text shows immediately")
    if re.search(r'<link[^>]+rel="stylesheet"',head): sp_.append(f"{nm}: an external stylesheet in the <head> blocks the first paint; keep CSS inline")
    for s_ in re.findall(r'<script[^>]+src="[^"]+"[^>]*>',pg):
        if 'googletagmanager.com' in s_: sp_.append(f"{nm}: analytics is a <script src> tag again; it must be loaded after the page (see the GA block)")
        elif ' async' not in s_ and ' defer' not in s_: sp_.append(f"{nm}: script without async/defer blocks the page: {s_[:70]}")
    if 'G-76DN6KF3WB' not in pg: sp_.append(f"{nm}: analytics missing")
    elif not re.search(r"addEventListener\('load',\s*whenIdle\)",pg) or "googletagmanager.com/gtag/js?id=G-76DN6KF3WB'" not in pg:
        sp_.append(f"{nm}: analytics no longer waits for the page to finish loading")
if os.path.exists(hp):
    fr=re.search(r'^/fonts/\*\n((?:[ \t]+.*\n?)+)',hd_+'\n',re.M)
    if not fr or not re.search(r'max-age=(\d+)',fr.group(1)) or int(re.search(r'max-age=(\d+)',fr.group(1)).group(1))<2592000:
        sp_.append("_headers: /fonts/* needs a long Cache-Control (30 days or more) so returning visitors don't re-download fonts")
for x in sp_: bad(x)
if not sp_: ok("fonts self-hosted and preloaded, analytics deferred, nothing render-blocking on any page")

# 17d. weight budgets for what a phone actually downloads on the first screen
BUDGET={'barber-pole.webp':40,'gift-certificate-amount.webp':60,'barber-pole-sm.webp':22,'sbs-emblem.webp':16,'sandy-mordan.webp':32,
        'og-image.jpg':150,'favicon-32.png':4,'fonts/cormorant-garamond-latin.woff2':45,'fonts/jost-latin.woff2':32,
        'gift-certificate-majesty.webp':60,'gift-certificate-executive.webp':60,'gift-certificate-sovereign.webp':60,
        'gift-video-poster.webp':50}
wb=[f"{f_} is {os.path.getsize(os.path.join(SITE,f_))/1024:.0f} KB, budget {kb} KB: re-export it smaller"
    for f_,kb in BUDGET.items() if os.path.exists(os.path.join(SITE,f_)) and os.path.getsize(os.path.join(SITE,f_))>kb*1024]
for nm,pg,url in every:
    kb=len(pg.encode('utf-8'))/1024
    if kb>100: wb.append(f"{nm}: the page itself is {kb:.0f} KB, budget 100 KB")
    elif kb>85: warn(f"{nm}: page is {kb:.0f} KB, close to the 100 KB budget")
if '<source media="(max-width:599px)" srcset="barber-pole-sm.webp" type="image/webp">' not in hero: wb.append("hero: phones must get barber-pole-sm.webp (the pole is the largest thing painted first)")
if not re.search(r'<img class="hero-pole"[^>]*fetchpriority="high"',hero): wb.append("hero pole lost fetchpriority=high")
unsized=[m_[:80] for pg_ in [x[1] for x in every] for m_ in re.findall(r'<img [^>]*>',pg_) if ' width=' not in m_ or ' height=' not in m_]
if unsized: wb.append(f"images without width and height make the page jump as it loads: {unsized[:3]}")
for x in wb: bad(x)
if not wb: ok("first-screen images, fonts and page sizes are all within their weight budgets")

# 17d-bis. the width and height on the tag must match the file on disk (added 2026-11-19)
# 17d above checks the attributes are PRESENT. Photos get replaced under the same
# filename (see the note in _headers), so a re-export at different dimensions leaves
# every tag quietly lying about its own size and the page jumps as it loads anyway.
# Stdlib only: preflight is the Netlify build command and must not need Pillow.
def imgsize(fp):
    """(width,height) of a PNG, JPEG or WebP. None if the format is not recognised."""
    try:
        with open(fp,'rb') as f_: b=f_.read(32768)
    except OSError: return None
    if b[:8]==b'\x89PNG\r\n\x1a\n' and b[12:16]==b'IHDR':
        return struct.unpack('>II', b[16:24])
    if b[:2]==b'\xff\xd8':
        i=2
        while i < len(b)-9:
            if b[i]!=0xFF: i+=1; continue
            m_=b[i+1]
            if m_ in (0xD8,0x01) or 0xD0<=m_<=0xD7: i+=2; continue
            ln=struct.unpack('>H', b[i+2:i+4])[0]
            if m_ in (0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF):
                hgt,wid=struct.unpack('>HH', b[i+5:i+9]); return (wid,hgt)
            i+=2+ln
        return None
    if b[:4]==b'RIFF' and b[8:12]==b'WEBP':
        c=b[12:16]
        if c==b'VP8X':
            return (int.from_bytes(b[24:27],'little')+1, int.from_bytes(b[27:30],'little')+1)
        if c==b'VP8 ':
            return (int.from_bytes(b[26:28],'little')&0x3FFF, int.from_bytes(b[28:30],'little')&0x3FFF)
        if c==b'VP8L':
            n_=int.from_bytes(b[21:25],'little')
            return ((n_&0x3FFF)+1, ((n_>>14)&0x3FFF)+1)
    return None

def _localfile(ref):
    ref=ref.split('?')[0].split('#')[0]
    if ref.startswith(('http','data:','//')): return None
    fp=os.path.join(SITE, ref.lstrip('/'))
    return fp if os.path.exists(fp) else None

dim=[]
for nm,pg,_u in every:
    for tag in re.findall(r'<img [^>]*>',pg):
        src=re.search(r'\ssrc="([^"]+)"',tag)
        aw=re.search(r'\swidth="(\d+)"',tag); ah=re.search(r'\sheight="(\d+)"',tag)
        if not (src and aw and ah): continue
        fp=_localfile(src.group(1))
        if not fp: continue
        real=imgsize(fp)
        if not real: continue
        tw,th=int(aw.group(1)),int(ah.group(1))
        # What makes the page jump is the SHAPE, not the size: the browser reserves
        # a box from the tag's ratio and the CSS width. A 192x192 file in a 52x52
        # tag is the same square, so nothing moves — it is only wasted bytes, and
        # that is a warning, not a reason to stop a deploy. An image whose stored
        # shape differs from its tag genuinely reshapes once it loads.
        if abs(real[0]/real[1] - tw/th) > 0.01:
            dim.append(f"{nm}: {src.group(1)} is {real[0]}x{real[1]} on disk, a different shape from "
                       f"the {tw}x{th} in its tag — the picture reshapes as it loads")
        elif real[0] > tw*2:
            warn(f"{nm}: {src.group(1)} is {real[0]}x{real[1]} but is only shown at "
                 f"{tw}x{th} — a smaller export would save bytes")
# A <picture> swaps FORMAT at the same shape. A phone-sized crop may be smaller, but
# a different aspect ratio would reshape the photo the moment the browser picks webp.
for nm,pg,_u in every:
    for pic in re.findall(r'<picture>.*?</picture>',pg,re.S):
        im=re.search(r'<img [^>]*\ssrc="([^"]+)"',pic)
        bf=_localfile(im.group(1)) if im else None
        bs=imgsize(bf) if bf else None
        if not bs: continue
        for ss in re.findall(r'<source [^>]*srcset="([^"]+)"',pic):
            f2=ss.split(',')[0].strip().split(' ')[0]
            fp2=_localfile(f2)
            s2=imgsize(fp2) if fp2 else None
            if not s2: continue
            if abs(s2[0]/s2[1] - bs[0]/bs[1]) > 0.02:
                dim.append(f"{nm}: {f2} is {s2[0]}x{s2[1]}, a different shape from the "
                           f"{im.group(1)} ({bs[0]}x{bs[1]}) it stands in for — the photo would "
                           f"reshape as soon as the browser picks webp")
for x in dim: bad(x)
if not dim: ok("every image's width and height match the file on disk, and each <picture> source keeps its shape")

# 17e. crawlers: sitemap lists exactly the real pages, robots.txt lets them in, links all lead somewhere
cr=[]
locs=re.findall(r'<loc>([^<]+)</loc>',smx); wantlocs=[u for _,_,u in indexable]
if sorted(locs)!=sorted(wantlocs): cr.append(f"sitemap.xml should list exactly the {len(wantlocs)} pages; differs by {sorted(set(locs)^set(wantlocs))}")
rb=rd('robots.txt')
if not re.search(r'^Sitemap:\s*https://scissorsbysandy\.com/sitemap\.xml\s*$',rb,re.M): cr.append("robots.txt lost its Sitemap line")
# The crawlers that decide whether an assistant can cite the shop when someone
# asks where to get a haircut in Old Bridge. A bare "User-agent: * / Allow: /"
# already lets them in, so this is not about access: it is about an edit that
# adds a Disallow later and silently takes the shop out of AI answers, which
# nothing else here would catch. A named group whose own block disallows the
# site beats the wildcard, so that is what this looks for.
AI_BOTS = ['OAI-SearchBot','Claude-SearchBot','PerplexityBot','ChatGPT-User','Claude-User',
           'Perplexity-User','GPTBot','ClaudeBot','Applebot','Amzn-SearchBot']
_groups, _cur = {}, []
for _ln in rb.splitlines():
    _ln = _ln.split('#')[0].strip()
    if not _ln: continue
    _k, _, _v = _ln.partition(':')
    _k, _v = _k.strip().lower(), _v.strip()
    if _k == 'user-agent':
        _cur = _groups.setdefault(_v.lower(), [])
    elif _k in ('allow','disallow') and _cur is not None:
        _cur.append((_k, _v))
_blocked = [b for b in AI_BOTS
            if any(k=='disallow' and v in ('/','') for k,v in _groups.get(b.lower(),[]))
            or (b.lower() not in _groups
                and any(k=='disallow' and v=='/' for k,v in _groups.get('*',[])))]
if _blocked:
    cr.append("robots.txt shuts out " + ', '.join(_blocked) +
              " — the shop cannot be cited in AI answers while that stands")

# The menu as structured data. It is what an assistant reads to answer "what do
# they do and what does it cost", and build.py generates it from prices.json so
# it cannot drift. Nothing checked that it was still there, or still right.
_shop = None
for _m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
    try: _d = json.loads(_m.group(1))
    except Exception: continue
    if isinstance(_d, dict) and _d.get('@type') == 'BarberShop': _shop = _d
if _shop is None:
    cr.append("no BarberShop block to carry the menu")
else:
    # Spanish is a selling point in this town and the page says so in words
    # ("Se habla espanol" in the description, "English and Spanish spoken" in
    # the schema description). Words are not a fact a search engine can filter
    # on; knowsLanguage is. It belongs on the business, not only on Sandy:
    # someone searching for a Spanish-speaking barber is asking about the shop.
    _lang = _shop.get('knowsLanguage') or []
    if sorted(str(x).lower() for x in _lang) != ['en','es']:
        cr.append(f"the shop schema should say it speaks English and Spanish; it says {_lang or 'nothing'}")

    _cat = (_shop.get('hasOfferCatalog') or {}).get('itemListElement') or []
    _got = {(o.get('itemOffered',{}).get('name'), o.get('price')) for o in _cat}
    _want = {(sv['name'], f"{sv['price']:.2f}") for cg in P['categories'] for sv in cg['services']}
    if not _cat:
        cr.append("the shop schema lists no services — run build.py to put the menu back")
    elif _got != _want:
        _d1 = sorted(n for n,_ in _want - _got); _d2 = sorted(n for n,_ in _got - _want)
        cr.append(f"the menu in the shop schema disagrees with prices.json: missing={_d1} stale={_d2}")
if re.search(r'^Disallow:\s*/\s*$',rb,re.M): cr.append("robots.txt has 'Disallow: /' which hides the whole site from search engines")
home_ids=set(re.findall(r'\sid="([^"]+)"',h))
for nm,pg,url in every:
    for href in set(re.findall(r'href="(/[^"]*)"',pg)):
        path,_,frag=href.partition('#'); path=path.split('?')[0]
        tgt=os.path.join(SITE,path.lstrip('/'),'index.html') if path.endswith('/') else os.path.join(SITE,path.lstrip('/'))
        if not os.path.exists(tgt): cr.append(f"{nm}: link to {href} leads nowhere")
        elif frag and path=='/' and frag not in home_ids: cr.append(f"{nm}: link to {href} points at a section that does not exist")
# The booking page is a checkout flow and deliberately carries no main nav (a
# nav on a checkout page leaks people back out of it), so it is left out of the
# "every page links to every other" rule on both sides of the count.
nav_pages=[x for x in indexable if x[0]!='book']
for sl in PAGES+INFO:
    n_in=sum(1 for nm,pg,url in nav_pages if nm!=sl and f'href="/{sl}/"' in pg)
    if n_in<len(nav_pages)-1: cr.append(f"/{sl}/ is not linked from every other page ({n_in} of {len(nav_pages)-1}); Google finds and values pages through links")
# every shop photo on a page is listed under that page in the sitemap, and every listed photo file exists
for nm,pg,url in indexable:
    blk=re.search(re.escape(f"<loc>{url}</loc>")+r'(.*?)</url>',smx,re.S)
    listed=set(re.findall(r'<image:loc>[^<]*/photos/([^<]+)</image:loc>',blk.group(1))) if blk else set()
    onpage=set(re.findall(r'srcset="[^"]*/photos/[^" ]+ 480w, /photos/([^" ]+) \d+w"',pg))
    if onpage!=listed: cr.append(f"{nm}: sitemap photo list differs from the page by {sorted(onpage^listed)}")
for f in re.findall(r'<image:loc>https://scissorsbysandy\.com/(photos/[^<]+)</image:loc>',smx):
    if not os.path.exists(os.path.join(SITE,f)): cr.append(f"sitemap lists {f} but the file does not exist")
for x in cr: bad(x)
if not cr: ok(f"sitemap lists exactly {len(wantlocs)} pages and their photos, robots.txt is open, every internal link resolves, every page links to every other")

# 17e-bis. EVERY reference of every kind resolves (added 2026-11-18)
# The demo's fonts silently stopped loading because the rewrite handled href= and
# src= but not CSS url(). Checking one known path would not have caught it: only
# walking every reference does. 17e already walks href="/..."; this walks src,
# srcset and url() too, on every page, so a mistyped image or a new @font-face
# cannot ship unnoticed.
REF=re.compile(r'(?:href|src)="([^"#][^"]*)"|srcset="([^"]+)"|url\((["\']?)([^)"\']+)\3\)')
rf=[]; nref=0
for nm,pg,url in every:
    for m_ in REF.finditer(pg):
        got=[m_.group(1)] if m_.group(1) else (
             [x.strip().split()[0] for x in m_.group(2).split(',') if x.strip()] if m_.group(2)
             else [m_.group(4)])
        for r in got:
            if re.match(r'(https?:|data:|tel:|mailto:|sms:|#|//)', r): continue
            nref+=1
            base=SITE if nm in ('home','404','book') else os.path.join(SITE,nm)
            tgt=os.path.normpath(os.path.join(base, r.split('?')[0].split('#')[0].lstrip('/'))) \
                if r.startswith('/') else os.path.normpath(os.path.join(base, r.split('?')[0].split('#')[0]))
            if r.startswith('/'): tgt=os.path.normpath(os.path.join(SITE, r.split('?')[0].split('#')[0].lstrip('/')))
            if os.path.isdir(tgt): tgt=os.path.join(tgt,'index.html')
            if not os.path.exists(tgt): rf.append(f"{nm}: {r} leads nowhere")
for x in rf: bad(x)
if not rf: ok(f"every one of the {nref} file references on the site resolves (links, images, srcset and CSS url())")

# 17e-ter. the Square booking page (ships dark until the Booksy -> Square cutover)
bk=[]
BOOK=os.path.join(SITE,'book.html')
if not os.path.exists(BOOK):
    bad("site/book.html is missing")
else:
    bp=open(BOOK,encoding='utf-8').read()
    hdrs=open(os.path.join(SITE,'_headers'),encoding='utf-8').read()
    meta_noindex = bool(re.search(r'<meta name="robots" content="noindex', bp))
    hdr_noindex  = bool(re.search(r'^/book\.html\s*\n\s*X-Robots-Tag:\s*noindex', hdrs, re.M))
    # is anything on the real site pointing at it yet?
    # Once book.html is itself an indexable page, a link it makes to itself (a step
    # anchor, a "start over" button) must not be mistaken for the rest of the site
    # having switched over to it.
    linked=[nm for nm,pg,_ in indexable if nm!='book' and re.search(r'href="/?book\.html', pg)]
    if linked:
        # cutover has happened: the page must now be indexable and Booksy must be gone
        if meta_noindex: bk.append("book.html is linked from "+", ".join(linked)+" but still carries meta robots noindex")
        if hdr_noindex:  bk.append("book.html is linked but _headers still sends X-Robots-Tag: noindex for it")
        if any('booksy.com' in pg for _,pg,_ in indexable):
            bk.append("book.html is linked but Booksy links are still on the site; finish the swap")
        # Section 17a now covers its title, description, canonical, h1, <main>,
        # og:image and lang along with every other indexable page. These are the
        # ones that only show up when the link is SHARED, which is exactly how
        # this page will travel: pasted into a text or a post.
        for frag,label,why in [
            ('<meta property="og:url"','og:url','the preview would name the wrong page'),
            ('<meta property="og:title"','og:title','the link would paste as a bare URL with no card'),
            ('<meta property="og:description"','og:description','the card would have no text under its title'),
            ('<meta property="og:type"','og:type','Facebook needs it to build a card at all'),
            ('<meta name="twitter:card"','twitter:card','the link would paste flat, with no picture'),
            ('<meta name="twitter:title"','twitter:title','the card would be untitled'),
            ('<meta name="twitter:description"','twitter:description','the card would have no text'),
            ('<meta name="twitter:image"','twitter:image','the card would have no picture')]:
            if frag not in bp: bk.append(f"book.html is live but has no {label}: {why}")
        # The worst thing this page could say once it takes real money.
        if "does not create a real appointment" in bp or "<b>Demo.</b>" in bp:
            bk.append("book.html carries a demo note telling people a booking here is not real. "
                      "It is, and always was — two test appointments went into the calendar to "
                      "prove it. Take the note out.")
    else:
        # pre-cutover: unlinked, and must stay out of the index
        if not meta_noindex: bk.append("book.html is not linked yet, so it needs meta robots noindex")
        if not hdr_noindex:  bk.append("book.html is not linked yet, so _headers needs an X-Robots-Tag noindex rule for it")
    # The note claiming a booking here is not real must never return, in either
    # mode: it was false the whole time, and on the live page it would talk
    # paying clients out of believing their own appointment.
    if "does not create a real appointment" in bp or "<b>Demo.</b>" in bp:
        bk.append("book.html says a booking here is not real. It is.")
    # its own references must resolve
    for m_ in re.finditer(r'(?:href|src)="([^"#][^"]*)"', bp):
        r=m_.group(1)
        if re.match(r'(https?:|data:|tel:|mailto:|sms:|#|//)', r): continue
        tgt=os.path.normpath(os.path.join(SITE, r.split('?')[0].split('#')[0].lstrip('/')))
        if os.path.isdir(tgt): tgt=os.path.join(tgt,'index.html')
        if not os.path.exists(tgt): bk.append(f"book.html: {r} leads nowhere")
    # the menu it books from must still agree with prices.json, exactly and in order
    mm=re.search(r'const CATS\s*=\s*(\[[\s\S]*?\]);', bp)
    if not mm: bk.append("book.html: service menu (CATS) not found")
    else:
        try: cats=json.loads(mm.group(1))
        except Exception as e: cats=None; bk.append(f"book.html: service menu is not valid JSON ({e})")
        if cats:
            got=[(c['name'],s_['name'],s_['price'],s_['min']) for c in cats for s_ in c['services']]
            want=[(html.unescape(c['name']),html.unescape(s_['name']),s_['price'],s_['minutes'])
                  for c in P['categories'] for s_ in c['services']]
            if got!=want:
                for i in range(max(len(got),len(want))):
                    g=got[i] if i<len(got) else None; w=want[i] if i<len(want) else None
                    if g!=w: bk.append(f"book.html service {i}: page has {g}, prices.json has {w}")
            ids=[s_.get('var','') for c in cats for s_ in c['services']]
            missing=[n for (_,n,_,_),v in zip(got,ids) if not v]
            if missing: bk.append("book.html: no Square id on "+", ".join(missing))
            if len(set(ids))!=len(ids): bk.append("book.html: two services share a Square id")
            odd=[v for v in ids if v and not re.fullmatch(r'[A-Z0-9]{20,32}', v)]
            if odd: bk.append("book.html: Square id not in Square's format: "+", ".join(odd))
for x in bk: bad(x)
if not bk: ok("booking page: menu matches prices.json, every service has its own Square id, refs resolve, and it stays out of the index until it is linked")

# 17f. the "page not found" page and the plain-text summary for AI assistants
ex=[]
if not re.search(r'<meta name="robots" content="noindex">',p404): ex.append("404.html must carry noindex")
if 'href="/"' not in p404: ex.append("404.html must link back to the homepage")
rel=[u for u in re.findall(r'(?:href|src|srcset)="([^"]+)"',p404) if not re.match(r'(/|https?://|tel:|sms:|mailto:|#)',u)]
if rel: ex.append(f"404.html has relative addresses that break when shown at a deeper path: {rel[:3]}")
ll=rd('llms.txt')
for s in svc:
    if f"- {norm(s['name'])}: ${s['price']}, {s['minutes']} minutes." not in ll: ex.append(f"llms.txt out of date for {norm(s['name'])}: run build.py")
hh_=re.search(r'<h3 class="visit-h">Hours</h3>\s*<p>(.*?)</p>',h,re.S)
for line in (hh_.group(1).split('<br>') if hh_ else []):
    if norm(line) and f"- {norm(line)}" not in ll: ex.append(f"llms.txt hours differ from the homepage: {norm(line)}")
if '(848) 230-5995' not in ll or '3813 US 9 North, Suite 101' not in ll: ex.append("llms.txt lost the phone or address")
if re.search(r'\b\d+\s+(Google\s+)?reviews\b|25\+|25 years|extraction',ll,re.I): ex.append("llms.txt breaks a house rule (review count, years, or 'extraction')")
for x in ex: bad(x)
if not ex: ok("404 page and llms.txt are in place and agree with prices.json and the homepage hours")

# 17g. gift certificates: the page, the homepage picture, and the one-tap text
# Added 2026-11-11. The page exists to give the holiday posts and the commercial
# somewhere to land, and to show the certificate. Taps on its buttons are counted
# in Analytics as gift_click, so its worth can be judged with numbers.
gf=[]; gp=rd('gift-certificates','index.html')
SMS='sms:+18482305995?&amp;body='
for nm_,pg_ in (('gift page',gp),('homepage gift section',h[h.find('<section id="gift">'):h.find('</section>',h.find('<section id="gift">'))])):
    if SMS not in pg_ or 'data-gift="text"' not in pg_: gf.append(f"{nm_}: the Text Sandy button is missing or lost its pre-filled message")
    if 'data-gift="call"' not in pg_: gf.append(f"{nm_}: the Call button lost its gift tracking")
    if '/gift-certificate-majesty.webp' not in pg_: gf.append(f"{nm_}: the certificate picture is missing")
if 'href="/gift-certificates/"' not in h[h.find('<section id="gift">'):h.find('<footer')]: gf.append("homepage gift section does not link to the gift page")
if "gtag('event', 'gift_click'" not in h: gf.append("gift_click tracking removed from the analytics block")
if '<iframe' in gp: gf.append("gift page embeds a video frame directly: YouTube must load only when play is pressed (it adds over 1 MB)")
yt=re.search(r'<a class="yt"[^>]*>',gp)
if not yt or 'target="_blank"' not in yt.group(0) or 'noopener' not in yt.group(0) or 'data-yt="' not in yt.group(0): gf.append("gift page film link is missing or not a click-to-play link")
ggb=[json.loads(m_.group(1)) for m_ in re.finditer(r'<script type="application/ld\+json">(.*?)</script>',gp,re.S)]
vo=next((x for x in ggb if x.get('@type')=='VideoObject'),None)
if not vo or not os.path.exists(os.path.join(SITE,str(vo.get('thumbnailUrl','')).replace(BASE+'/',''))): gf.append("gift page VideoObject schema missing, or its thumbnail file is gone")
gvis=dict((norm(q),norm(a_)) for q,a_ in re.findall(r'<summary>(.*?)</summary>\s*<p>(.*?)</p>',gp,re.S))
gfq=next((x for x in ggb if x.get('@type')=='FAQPage'),{})
if not gvis or gvis!={norm(q['name']):norm(q['acceptedAnswer']['text']) for q in gfq.get('mainEntity',[])}: gf.append("gift page FAQ schema differs from the visible answers")
gtxt=norm(re.sub(r'<(script|style)[^>]*>.*?</\1>','',gp,flags=re.S))
if not re.search(r'two years',gtxt,re.I) or re.search(r'one year|1 year',gtxt,re.I): gf.append("gift page must say certificates are valid two years from purchase (that is what is printed on them)")
if re.search(r'signature',gtxt.replace('The Signature',''),re.I): gf.append("gift page uses 'signature' as an adjective; it collides with The Signature, a real service")
if re.search(r'supporting my small business|extraction|25\+|25 years|\b\d+\s+(Google\s+)?reviews\b',gtxt,re.I): gf.append("gift page breaks a house copy rule")
if 'Reuzel' in gp: gf.append("gift page mentions Reuzel")
ghh=re.search(r'<h3 class="visit-h">Hours</h3>\s*<p>(.*?)</p>',gp,re.S); hh0=re.search(r'<h3 class="visit-h">Hours</h3>\s*<p>(.*?)</p>',h,re.S)
if not ghh or not hh0 or ghh.group(1)!=hh0.group(1): gf.append("gift page hours differ from the homepage")
# Dollar-amount certificates (15 Dec 2026): the "A dollar amount" choices are gift
# values, not service prices, so they are checked against the limits the gift
# function enforces (netlify/shared/gift.mjs) instead of against prices.json.
gdol=re.search(r'<optgroup label="A dollar amount, toward any service">(.*?)</optgroup>',gp,re.S)
gsh=open(os.path.join(os.path.dirname(SITE),'netlify','shared','gift.mjs')).read()
gmin=re.search(r'MIN_DOLLARS\s*=\s*(\d+)',gsh); gmax=re.search(r'MAX_DOLLARS\s*=\s*(\d+)',gsh)
if not gdol or not gmin or not gmax: gf.append("gift page lost its dollar-amount choices, or gift.mjs lost MIN_DOLLARS/MAX_DOLLARS")
else:
    for o_ in re.findall(r'<option[^>]*data-amount="([^"]*)"[^>]*>([^<]*)</option>',gdol.group(1)):
        if o_[0]=='other': continue
        if not o_[0].isdigit() or not int(gmin.group(1))<=int(o_[0])<=int(gmax.group(1)) or o_[1].strip()!='$'+o_[0]:
            gf.append(f"gift page dollar choice {o_} is outside ${gmin.group(1)} to ${gmax.group(1)} or mislabeled")
    if not re.search(r'data-amount="other"',gdol.group(1)): gf.append("gift page lost the Another amount choice")
    gam=re.search(r'<input[^>]*id="gAmt"[^>]*>',gp)
    if not gam or f'min="{gmin.group(1)}"' not in gam.group(0) or f'max="{gmax.group(1)}"' not in gam.group(0): gf.append("gift page amount box limits differ from gift.mjs")
gtxt_p=norm(re.sub(r'<(script|style)[^>]*>.*?</\1>','',gp.replace(gdol.group(0),'') if gdol else gp,flags=re.S))
# A figure on the page is a service price, or one of the dollar amounts sold (the
# choices above, and the lowest and highest amount allowed).
gok={s['price'] for s in svc}
if gdol and gmin and gmax:
    gok|={int(a) for a in re.findall(r'data-amount="(\d+)"',gdol.group(1))}|{int(gmin.group(1)),int(gmax.group(1))}
for amt in re.findall(r'\$(\d[\d,]*)',gtxt_p):
    if int(amt.replace(',','')) not in gok: gf.append(f"gift page quotes ${amt}, which is neither a price in prices.json nor a gift amount sold")
# Added 2026-11-11 at Luis's request: the gift page is in the menu of every page
# (on the homepage the menu's "Gift Certificates" goes to the homepage gift section).
for nm_,pg_,_ in every[1:]:
    if nm_=='book': continue   # checkout flow: no main nav by design
    mnu=re.search(r'<nav aria-label="Main">(.*?)</nav>',pg_,re.S)
    if not mnu or 'href="/gift-certificates/"' not in mnu.group(1): gf.append(f"{nm_}: the menu has no Gifts link to the gift certificates page")
if 'href="#gift"' not in (re.search(r'<nav aria-label="Main">(.*?)</nav>',h,re.S) or [None,''])[1]: gf.append("homepage menu lost its Gift Certificates link")
if 'href="/gift-certificates/" aria-current="page"' not in gp: gf.append("gift page menu does not mark Gifts as the current page")
for x in gf: bad(x)
if not gf: ok("gift certificates: page, homepage picture, Text Sandy button, click-to-play film, tracking, and a Gifts link in every menu")

# 17h. dated offers in the gold bar retire themselves, and may not outstay their date
# The bar carries "OFFER-ENDS yyyy-mm-dd". From the next day visitors see the
# standing line instead (a two-line script in the bar does it, so nothing stale
# is ever shown even if nobody touches the site). The preflight then refuses the
# next deploy until the expired offer is taken out, so it gets cleaned up.
of=[]; om=re.search(r'OFFER-ENDS (\d{4}-\d{2}-\d{2})',h)
if om:
    end=datetime.date.fromisoformat(om.group(1)); nxt=end+datetime.timedelta(days=1)
    if f"Date.parse('{nxt.isoformat()}T00:00:00-05:00')" not in h: of.append(f"promo bar says the offer ends {end} but its switch-off script uses a different date")
    strip=re.search(r'<p class="responders" id="weekday" data-offer>(.*?)</p>',h,re.S)
    if not strip or f"through {end.strftime('%B')} {end.day}" not in norm(strip.group(1)): of.append(f"the offer line in Services must say 'through {end.strftime('%B')} {end.day}'")
    if 'offer-default"' not in h or 'html.offer-over [data-offer]{display:none}' not in h: of.append("promo bar has no standing line to fall back to when the offer ends")
    left=(end-datetime.date.today()).days
    if left<0: of.append(f"the offer in the gold bar ended {end}. Visitors already see the standing line, but take the offer out of the promo bar and the Services section before deploying")
    elif left<=10: warn(f"the offer in the gold bar ends in {left} days ({end})")
elif 'data-offer' in h: of.append("promo bar has an offer with no OFFER-ENDS date")
bar=re.search(r'<div class="promo-bar">.*?</div>',h,re.S)
for nm,pg,url in every[1:]:
    if nm=='book': continue   # checkout flow: no promo bar by design
    if not bar or bar.group(0) not in pg: of.append(f"{nm}: promo bar differs from the homepage's: run build.py")
for x in of: bad(x)
if not of: ok("gold bar offer is dated, switches itself off, and is identical on every page" if om else "gold bar is identical on every page")

# 17i. nothing in the header may change height when the fonts arrive
# The header is in the page flow, so a menu or gold bar that wraps differently in
# the stand-in font shoves the whole page down and back (Google's test scored the
# first build of this 0.18 for layout shift, "poor"; it is ~0.00 with these rules).
hs_=[]
for need_,why in [("  .promo-bar{flex-wrap:nowrap;white-space:nowrap;overflow:hidden;gap:0}","the gold bar must be a single unwrappable line on wide screens"),
                  ("    nav ul{flex-wrap:nowrap;","on phones and tablets the menu must be one row that cannot wrap"),
                  ("    nav ul li:nth-child(n+6){order:2}","on the narrowest phones the menu must break into two FIXED rows"),
                  ("    .promo-line:not(.offer-default),.offer-over .promo-line.offer-default{display:block;overflow:hidden}","on phones the gold bar must be fixed lines"),
                  ("  .topstack{position:sticky}","the header must be sticky (in the page flow), not floating over the hero")]:
    if need_ not in h: hs_.append(f"header rule removed: {why}")
for fam in ('CG-Georgia','CG-Times','CG-NotoSerif','CG-DejaVu','J-HelveticaNeue','J-Arial','J-Roboto','J-DejaVu'):
    if not re.search(r"@font-face\{font-family:'"+fam+r"';src:local\([^}]*size-adjust:\d+%",h) or h.count(f"'{fam}'")<2:
        hs_.append(f"stand-in font {fam} missing: text would re-wrap when the real font loads")
if len(re.findall(r'class="promo-line"[^>]*data-offer',h))>2: hs_.append("the gold bar offer must fit in two lines on a phone")
for x in hs_: bad(x)
if not hs_: ok("header cannot change height when fonts load; stand-in fonts are width-matched")

# ---------- 18. Booksy is retired: clients must never be told to use it (added 2026-11-27) ----------
# After the cutover an FAQ still said "give 24 hours' notice, in Booksy or by call
# or text", in both the visible answer and the copy Google reads. Booksy is locked,
# so that sent clients to a dead end. Once bookings are on the site, the word may
# only survive where no client can see it: code, comments and data-booksy markers.
if not ON_BOOKSY:
    seen_=[]
    def _client_text(raw):
        raw=re.sub(r'<!--.*?-->','',raw,flags=re.S)
        raw=re.sub(r'<script(?![^>]*application/ld\+json)[^>]*>.*?</script>','',raw,flags=re.S|re.I)
        raw=re.sub(r'<style[^>]*>.*?</style>','',raw,flags=re.S|re.I)
        return re.sub(r'\sdata-booksy(?:="[^"]*")?','',raw)
    for dp_,_d,fs_ in os.walk(SITE):
        for fn_ in fs_:
            if not fn_.endswith(('.html','.txt','.xml','.webmanifest','.json')): continue
            fp_=os.path.join(dp_,fn_); rel_=os.path.relpath(fp_,SITE)
            raw_=open(fp_,encoding='utf-8',errors='ignore').read()
            txt_=_client_text(raw_) if fn_.endswith('.html') else raw_
            for m_ in re.finditer(r'.{0,50}booksy.{0,40}',txt_,re.I|re.S):
                seen_.append(f"{rel_}: …{' '.join(m_.group(0).split())}…")
    for x in seen_[:6]: bad(f"Booksy is retired but clients can still read it: {x}")
    if len(seen_)>6: bad(f"…and {len(seen_)-6} more client-visible Booksy mentions")
    if not seen_: ok("bookings are on the site and no page, FAQ, schema or listing file tells a client to use Booksy")

# ---------- 19. the site's own test suite must pass (added 2026-11-27) ----------
# The booking and cutover tests had quietly gone stale (a date six days out landed
# in next month; the cutover test still expected Booksy). They now run on every
# deploy so a broken test can never sit unnoticed again. Browser tests need
# Playwright; where it is missing they say SKIP, and this reports that as a
# warning so the gap is visible rather than hidden.
import subprocess, shutil as _sh
TESTS=os.path.join(HERE,'..','tests')
if os.environ.get('SBS_PREFLIGHT_NO_TESTS') or not os.path.isdir(TESTS):
    pass   # throwaway copies (the cutover test's) carry no tests folder
else:
    tf_, skipped_, ran_ = [], [], 0
    node_=_sh.which('node')
    env_=dict(os.environ, SBS_PREFLIGHT_NO_TESTS='1')
    for fn_ in sorted(os.listdir(TESTS)):
        fp_=os.path.join(TESTS,fn_)
        if fn_.endswith('.test.py'): cmd_=[sys.executable,fp_]
        elif fn_.endswith('.test.mjs'):
            if not node_: skipped_.append(fn_); continue
            cmd_=[node_,fp_]
        else: continue
        try:
            r_=subprocess.run(cmd_,capture_output=True,text=True,timeout=240,env=env_,cwd=os.path.join(HERE,'..'))
        except subprocess.TimeoutExpired:
            tf_.append(f"{fn_} timed out"); continue
        out_=r_.stdout+r_.stderr
        if r_.returncode!=0:
            why_=[l.strip() for l in out_.splitlines() if l.startswith('FAIL') or 'Error' in l][:2]
            tf_.append(f"{fn_}: {'; '.join(why_) or 'exit '+str(r_.returncode)}")
        elif out_.lstrip().startswith('SKIP'): skipped_.append(fn_)
        else: ran_+=1
    for x in tf_: bad(f"test failed — {x}")
    if skipped_: warn(f"{len(skipped_)} browser test(s) skipped here (no Playwright/node): {', '.join(skipped_)}")
    if not tf_: ok(f"site test suite passes ({ran_} test files ran" + (f", {len(skipped_)} skipped)" if skipped_ else ")"))

# ---------- report ----------
print("="*66); print("PREFLIGHT —", os.path.basename(IDX)); print("="*66)
for m in passes: print(f"  ok    {m}")
for m in warns:  print(f"  warn  {m}")
for m in fails:  print(f"  FAIL  {m}")
print("-"*66)
print(f"{len(passes)} passed, {len(warns)} warnings, {len(fails)} failures")
print("SAFE TO DEPLOY" if not fails else "DO NOT DEPLOY — fix the failures above")
sys.exit(1 if fails else 0)
