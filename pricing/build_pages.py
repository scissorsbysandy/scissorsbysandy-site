#!/usr/bin/env python3
"""
Scissors by Sandy — service pages.

Builds the dedicated pages from prices.json plus the homepage:
    site/haircuts/index.html
    site/kids-haircuts/index.html
    site/hot-towel-shaves/index.html
    site/facials-and-treatments/index.html
    site/weddings/index.html
    site/gift-certificates/index.html   (its own layout: see GIFT below)
and two small files that are generated from the same sources so they cannot drift:
    site/404.html     the "page not found" page (never indexed)
    site/llms.txt     a plain-text summary of the shop for AI assistants

Run automatically at the end of build.py, or on its own:  python3 build_pages.py

Everything a visitor could see disagree between pages is pulled from ONE place:
  - prices, durations, descriptions, Booksy deep links  -> prices.json
  - styles, promo bar, hours, footer, analytics          -> site/index.html
So a price change is one edit in prices.json, then build.py, and every page follows.
The preflight re-checks all of it before any deploy.
"""
import json, os, re, html

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, '..', 'site')
D = json.load(open(os.path.join(HERE, 'prices.json')))
import booking
WID = D['booksy']['widget_base'].replace('&', '&amp;')
PROF = D['booksy']['profile_url']
# Every "Book" link asks booking.py where it goes, so the cutover is one value
# in prices.json rather than a hunt through every page.
BOOK_GENERAL, BOOK_GENERAL_ATTRS = booking.link(D)
BASE = 'https://scissorsbysandy.com'
TEL = '<a href="tel:+18482305995">(848) 230-5995</a>'
SVC = {s['id']: s for c in D['categories'] for s in c['services']}
BOOKABLE = {i for i, s in SVC.items() if s.get("variantId")}  # every menu service books online
CAT = {s['id']: c for c in D['categories'] for s in c['services']}

# ---------------------------------------------------------------- the pages
# Copy is written in Sandy's voice: first person, warm, plain. Never ranks one
# service above another, never repeats her years outside Meet Sandy, never shows
# a review count, keeps Reuzel to haircuts, and says "deep pore cleanse", never
# "extractions", for the facial.
def P(i): return f"${SVC[i]['price']}"
def M(i): return f"{SVC[i]['minutes']} min"

PAGES = [
  dict(
    slug='haircuts', guide_sub='A quick guide', nav='Haircuts',
    title="Men's Haircuts in Old Bridge, NJ | Scissors by Sandy",
    desc="Scissor cuts, skin fades, crew cuts and kids' cuts in a private one-chair barber suite in Old Bridge, NJ. Every cut includes a wash. By appointment.",
    h1="Men's Haircuts", where="Old Bridge, NJ",
    tag="Scissor cuts · Fades · Crew cuts · Kids",
    intro="Every cut in my chair starts with a wash and a real conversation about what you want and how you wear your hair day to day. Then I take my time. It's one chair, so nobody is waiting on you and nothing gets rushed.",
    groups=[("The Cuts", ['executive','signature','freshfade','regiment','royalroots'],
             "In the chair, I use Muk &amp; Reuzel hair products."),
            ("Color", ['greyblend'], None)],
    # real shop photos beside each cut, square so close-ups and wider shots look equally framed
    # (guide cards stay text-only on this page)
    pic_ratio=1.0,
    # one wide photo above the guide (Sandy's shears), captioned in her voice
    guide_fig=('barber-shears-scissor-cut-old-bridge-nj', 960, "Sandy's haircutting shears laid out on a navy towel in her suite",
               "My shears. The Executive is cut with these alone."),
    pics={'executive': ('scissor-cut-slicked-back-old-bridge-nj-sq', 960, "Slicked-back scissor cut, The Executive, at Scissors by Sandy in Old Bridge, NJ"),
          'signature': ('skin-fade-beard-haircut-old-bridge-nj-sq', 960, "Textured top blended into faded sides, The Signature, cut with clippers and shears"),
          'freshfade': ('skin-fade-fresh-fade-old-bridge-nj-sq', 960, "Skin fade blended up to a short top, The Fresh Fade, at Scissors by Sandy in Old Bridge, NJ"),
          'regiment': ('crew-cut-regiment-old-bridge-nj-sq', 960, "Short, even crew cut, The Regiment"),
          'royalroots': ('kids-haircut-fade-old-bridge-nj-sq', 960, "Boy's haircut with a clean fade, The Royal Roots, for ages 12 and under"),
          'greyblend': ('grey-blending-men-old-bridge-nj-sq', 960, "Grey blending on a short men's cut at Scissors by Sandy")},
    guide=("Which cut is yours?", [
        ("Scissors only", f"The Executive. Shaped entirely with shears, no clippers at all. Grows out softer. {M('executive')}."),
        ("Clippers and shears", f"The Signature. Both tools, blended so you can't see where one stops. {M('signature')}."),
        ("A skin fade", f"The Fresh Fade. Clippers only, from a bare skin line up. {M('freshfade')}."),
        ("Short and even", f"The Regiment. The classic crew cut, uniform rather than faded. {M('regiment')}."),
        ("Ages 12 and under", f"The Royal Roots. Patient and unhurried. {M('royalroots')}."),
    ]),
    quotes=["Timothy H.", "Joe W.", "Esdras V."],
    faq=[
      ("Is a wash included?", "Yes. Every haircut on my menu includes a wash."),
      ("What makes The Executive different?", f"It's cut entirely with shears, no clippers and no guards, with every line judged by eye. That takes longer, about {M('executive')}, and the result grows out softer and sits more naturally."),
      ("Do you cut children's hair?", "Yes. The Royal Roots is a wash and cut for my youngest gentlemen, ages 12 and under. Patient, unhurried, and taken as seriously as any cut in the chair."),
      ("Can I add a shave or beard work to my cut?", f"Yes. My packages pair a cut with a hot towel straight-razor shave or beard shaping for less than booking them separately, from {P('gentleman')} to {P('sovereign')}. You'll find them on the hot towel shaves page."),
      ("Do you cut curly hair?", "Yes. Curls and waves need a patient hand. I look at how your hair falls and springs before I take length off, so the shape sits right once it's dry, whether that's a scissor cut on top or a fade on the sides."),
    ],
    more=['kids-haircuts', 'hot-towel-shaves', 'facials-and-treatments', 'weddings'],
  ),
  dict(
    slug='kids-haircuts', guide_sub='Before the first visit', nav='Kids',
    title="Kids' Haircuts in Old Bridge, NJ | Scissors by Sandy",
    desc="Kids' haircuts for ages 12 and under in a private one-chair barber suite in Old Bridge, NJ. A wash and a patient, unhurried cut. By appointment.",
    h1="Kids' Haircuts", where="Old Bridge, NJ",
    tag="Ages 12 and under · Wash and cut",
    intro="Kids notice when someone takes their time with them. My suite has one chair, so it's one child at a time, with no line behind us and no reason to hurry. Every cut starts with a wash and gets the same care as any other cut in my chair.",
    groups=[("The Cut", ['royalroots'], None)],
    pic_ratio=1.0,
    pics={'royalroots': ('kids-haircut-fade-old-bridge-nj-sq', 960, "Boy's haircut with a clean fade, The Royal Roots kids' cut at Scissors by Sandy in Old Bridge, NJ")},
    guide=("Good to know", [
        ("Ages 12 and under", f"The Royal Roots is a wash and cut for my youngest gentlemen. {M('royalroots')}, {P('royalroots')}."),
        ("One child at a time", "It's a private one-chair suite. No waiting room, no line, and no other chairs in the room."),
        ("By appointment", "The time you book is held for your child, so you walk in and we start."),
        ("Easy parking", "Free parking directly outside the suite at The Shoppes at Old Bridge."),
    ]),
    quotes=["Danielle K.", "Joselyn C."],
    faq=[
      ("What ages is The Royal Roots for?", f"Ages 12 and under. It's a wash and cut, {M('royalroots')}, {P('royalroots')}. From 13 up, book any cut on my haircut menu."),
      ("Do you take walk-ins for kids' cuts?", "No. I'm by appointment only, and that's what keeps it calm. The time is held for your child, with no waiting room and no rushing."),
      ("Do you cut a ring bearer's hair for a wedding?", f"Yes. The Royal Roots is the cut for a ring bearer, {P('royalroots')} for ages 12 and under. The groom and groomsmen packages are on the weddings page."),
      ("Where are you, and is there parking?", "The Shoppes at Old Bridge, 3813 US 9 North, Suite 101, Old Bridge, NJ 08857. There's free parking directly outside the suite."),
    ],
    more=['haircuts', 'hot-towel-shaves', 'facials-and-treatments', 'weddings'],
  ),
  dict(
    slug='hot-towel-shaves', guide_sub='A quick guide', nav='Shaves',
    title="Hot Towel Straight-Razor Shaves in Old Bridge, NJ",
    desc="Hot towel straight-razor shaves and beard shaping in a private one-chair barber suite in Old Bridge, NJ. The Royal, The Majesty and The Statesman.",
    h1="Hot Towel Straight-Razor Shaves", where="Old Bridge, NJ",
    tag="The Majesty · The Royal · The Statesman",
    intro="A real hot towel straight-razor shave needs time, and in my suite there's nobody waiting behind you. Warm towels soften the beard, the straight razor does the rest, and you walk out feeling better than when you came in.",
    groups=[("Shaves & Beard", ['majesty','royal','statesman'], None),
            ("Pair It With a Cut", ['sovereign','regent','ambassador','officer','gentleman'], None)],
    # real shop photos beside the service they show (files in site/photos/, 480w + larger width)
    pics={'majesty': ('majesty-straight-razor-shave-old-bridge-nj', 960, "Sandy giving The Majesty Hot Towel Straight-Razor Shave in her private suite in Old Bridge, NJ"),
          'royal': ('straight-razor-shave-old-bridge-nj', 960, "Straight razor shave in Sandy's private barber suite in Old Bridge, NJ"),
          'statesman': ('beard-shaping-clippers-old-bridge-nj', 960, "Beard shaped with clippers during The Statesman Beard Shaping")},
    # same order as the guide cards below
    guide_pics=[('majesty-facial-steam-barber-suite', 800, "Facial steam during The Majesty in the barber suite"),
                ('straight-razor-beard-line-lather', 800, "Beard lines finished with a straight razor over warm lather"),
                ('statesman-beard-trim-clippers', 800, "Sandy shaping a full beard with clippers")],
    guide=("Which one should I book?", [
        ("The whole ritual", f"The Majesty. Facial steam, exfoliation, warm aromatic towels and a straight razor shave, finished with a customized mini facial. {M('majesty')}."),
        ("A close shave", f"The Royal. Warm towels, premium products, a straight razor shave and a beard trim. {M('royal')}."),
        ("Keeping the beard", f"The Statesman. Full beard sculpting with clippers and a hot towel, no straight razor. {M('statesman')}."),
    ]),
    quotes=["Jon D."],
    faq=[
      ("What's the difference between The Royal and The Majesty?", f"The Royal is a hot towel straight-razor shave with warm towels, premium products and a beard trim, in {M('royal')}. The Majesty is the longer ritual, {M('majesty')}: facial steam, exfoliation, warm aromatic towels and a straight razor shave, finished with a customized mini facial. The beard trim comes with The Royal only."),
      ("I want to keep my beard. What should I book?", "The Statesman. It's full beard sculpting and detailing with clippers and a hot towel, shaped to your face, with no straight razor."),
      ("Can I get a shave and a haircut together?", f"Yes. The packages pair a cut with a shave or beard shaping for less than booking each on its own, from {P('gentleman')} for The Gentleman to {P('sovereign')} for The Sovereign."),
    ],
    more=['haircuts', 'kids-haircuts', 'facials-and-treatments', 'weddings'],
  ),
  dict(
    slug='facials-and-treatments', guide_sub='Thirty minutes, start to finish', nav='Treatments',
    title="Men's Facials & Waxing in Old Bridge, NJ | Scissors by Sandy",
    desc="A 30-minute men's mini facial, scalp treatment and nose, ear and eyebrow waxing in a private one-chair barber suite in Old Bridge, NJ. By appointment.",
    h1="Facials & Treatments", where="Old Bridge, NJ",
    tag="Mini facial · Scalp treatment · Waxing",
    intro="Not every visit has to be about the haircut. A thirty-minute facial, a scalp treatment, or a quick tidy of brows and ears, done privately in my suite with nobody else in the room. Book any of them on their own, or add them to your cut.",
    groups=[("Treatments", ['minifacial','scalp'], None),
            ("Waxing", ['nosewax','earwax','browwax'], None),
            ("With a Cut", ['diplomat'], None)],
    guide=("What to expect from the Mini Facial", [
        ("Steam and towels", "Warm steam and towels to relax the skin and open things up."),
        ("Cleanse", "A gentle cleanse and exfoliation, then a deep pore cleanse."),
        ("Finish", "A hydrating mask and a moisturizer suited to your skin."),
    ]),
    quotes=["Boardwalk Runner"],
    faq=[
      ("How long is the Mini Facial?", f"Thirty minutes, {P('minifacial')}. It's relaxing on its own, or you can add it to any cut."),
      ("Can I add a treatment to my haircut?", f"Yes. Book them together and they're done in one visit. The Diplomat pairs The Signature cut with a Scalp Treatment for {P('diplomat')}."),
      ("How long does waxing take?", "About ten minutes each for nose, ear or eyebrow waxing, so they fit easily into any appointment."),
    ],
    more=['haircuts', 'kids-haircuts', 'hot-towel-shaves', 'weddings'],
  ),
  dict(
    slug='weddings', guide_sub='Planned with you, timed for the photos', nav='Weddings', wedding=True,
    title="Wedding Haircuts in Old Bridge, NJ | Scissors by Sandy",
    desc="Groom and groomsmen packages in a private one-chair barber suite in Old Bridge, NJ: a trial cut, a wedding-week cut and shave, and a day-before touch-up.",
    h1="Weddings", where="Old Bridge, NJ",
    tag="For the groom and his party",
    intro="A wedding cut isn't a regular cut. I plan it with you, test it, and time it so it looks its best in every photo. Every appointment is private, one client at a time, in my own suite.",
    groups=[("Book Your Own Appointment", ['gentleman','ambassador'], "Wedding party rate: $10 off each when three or more of you book for the same wedding.")],
    guide=("The groom's timeline", [
        ("4 to 6 weeks out", "Consultation and trial cut. We settle the style and the timing together."),
        ("2 to 5 days before", "Wedding-week visit: your cut, The Majesty Hot Towel Straight-Razor Shave or The Statesman for a beard, and a Scalp Treatment."),
        ("The day before", "A quick touch-up of the neckline and edges, so everything is crisp for the photos."),
    ]),
    quotes=["Ross M."],
    faq=[
      ("When should I book?", "Wedding weeks fill up fast. Reach out 2 to 3 months before the date."),
      ("When should I get my wedding haircut?", "Fades look sharpest cut 1 to 3 days before; tapers settle best about a week out. I'll set your timing at the consultation."),
      ("How does The Wedding Party work?", "I hold the suite for your party alone, on the day you choose, for about 5 to 6 hours. It's a small one-chair suite, so each of you comes in for your own time in the chair and nobody else is booked in between. It's $595 for the groom and four groomsmen, and additional groomsmen are $110 each, up to six of you in all."),
      ("Is there a deposit?", "Only for The Wedding Party, which is held with a 50% deposit, refundable up to 7 days before the date. The Groom and The Groomsmen need no deposit."),
    ],
    more=['haircuts', 'kids-haircuts', 'hot-towel-shaves', 'facials-and-treatments'],
  ),
  # Sandy's own page (21 Dec 2026). No priced menu: 'about' swaps the services
  # section for her story, and keeps the page out of the top menu (the footer and
  # the homepage's Meet Sandy section link to it).
  dict(
    slug='meet-sandy', guide_sub='What to expect', nav='Meet Sandy', about=True,
    title="Female Barber in Old Bridge, NJ | Scissors by Sandy",
    desc="Meet Sandy Mordan, a female master barber with her own one-chair suite in Old Bridge, NJ. Haircuts, fades and straight razor shaves. Se habla español.",
    h1="Female Barber", where="Old Bridge, NJ",
    tag="Master barber · Woman-owned · Se habla español",
    intro="I'm Sandy Mordan, and this is my own suite at The Shoppes at Old Bridge. It's one chair, so from the wash to the last look in the mirror, you're with me.",
    bio=[
      "I've been behind the chair for more than 25 years, in some of the finest barbershops across North and Central New Jersey. Some of my clients have been with me for nearly ten years, and some for nearly fifteen.",
      "In the summer of 2026 I opened a place of my own. It's just me here, and I like it that way. I get to look at how your hair grows, hear what you want, and take my time getting it right.",
      "If you've been looking for a female barber, come sit with me. Not sure what to ask for? Tell me how you wear your hair and we'll work it out together. Y sí, hablo español.",
    ],
    groups=[],
    guide_pics=[('barber-shears-scissor-cut-old-bridge-nj', 960, "Sandy's haircutting shears laid out on a navy towel in her suite"),
                ('female-barber-straight-razor-shave-old-bridge-nj', 800, "Sandy, a female master barber, giving a straight razor shave in her suite in Old Bridge, NJ"),
                ('barber-chair-private-suite-old-bridge-nj', 960, "The one barber chair in Sandy's private suite")],
    guide=("In My Chair", [
        ("Your haircut", "It starts with a wash and a real conversation about what you want. Scissors only, clippers and shears, a skin fade or a crew cut, all cut by me."),
        ("Your shave", "Warm towels first, then a traditional straight razor. If you're keeping the beard, I'll shape it for you instead."),
        ("Your time", "One chair and one client at a time. No waiting room, no line, and nobody hurrying us along."),
    ]),
    quotes=["Michael T.", "Boardwalk Runner", "Esdras V."],
    faq=[
      ("Will I have the same barber every time?", "Yes, me. It's one chair and I'm the only barber here, so there's no handing you off to anyone else."),
      ("Do you do fades and straight razor shaves?", "I do both. The Fresh Fade is a clippers-only skin fade, and The Royal and The Majesty are traditional straight razor shaves with warm towels."),
      ("Do you speak Spanish? ¿Habla español?", "Yes. Hablo español, so tell me what you want in whichever language is easiest for you. Sí, hablo español: dígame cómo quiere su corte."),
      ("How do I book with you?", "Online any time, or call or text me at (848) 230-5995. I'm by appointment only, so the time you book is held for you."),
    ],
    more=['haircuts', 'hot-towel-shaves', 'kids-haircuts', 'facials-and-treatments'],
  ),
]
# ---------------------------------------------------------------- gift certificates
# Not a service page: no bookable menu. It shows the certificate, explains how to
# get one, and carries the holiday film. Certificates are valid two years from
# purchase (that is what is printed on them) and never show a price.
SMS_GIFT = "sms:+18482305995?&amp;body=Hi%20Sandy%2C%20I%27d%20like%20a%20gift%20certificate%20for%20"
YT_ID = "qBRX3ygPb3I"          # "The Gift He'll Actually Use", on the shop's YouTube channel
YT_UPLOADED = "2026-11-06T13:31:23Z"
GIFT = dict(
    slug='gift-certificates',
    title="Barber Gift Certificates, Old Bridge NJ | Scissors by Sandy",
    desc="Give a haircut or hot towel straight-razor shave, or a dollar amount toward any service. Buy online or by phone, ready to print or forward. Old Bridge, NJ.",
    h1="Gift Certificates", where="Old Bridge, NJ",
    tag="For a service or a dollar amount",
    intro="A haircut or a hot towel straight-razor shave is a gift that gets used. I make each certificate for the service you choose, or for a dollar amount they can put toward anything on my menu, with their name on it, ready to print or forward.",
    steps=[
        ("Choose a service or an amount", "Any service on my menu or a package, or a dollar amount from $20 to $1,000 they can put toward anything. Not sure? Tell me who it's for and I'll help you pick."),
        ("Buy it here, or call or text me", "Pay online on this page and give me the name to put on it. Or call or text (848) 230-5995."),
        ("Print it or forward it", "Bought here, it comes to your email the moment you pay, made out and ready to print or forward. Printed certificates are also ready at the shop."),
        ("They book when they're ready", "Online at scissorsbysandy.com, or by call or text. It's valid for two years from purchase."),
    ],
    ideas=[
        ("A hot towel straight-razor shave", f"The Majesty, {M('majesty')}, {P('majesty')}. The Royal, {M('royal')}, {P('royal')}.", 'hot-towel-shaves', "About the shaves"),
        ("A haircut", f"The Executive {P('executive')}, The Signature {P('signature')}, The Fresh Fade {P('freshfade')}, The Regiment {P('regiment')}.", 'haircuts', "About the cuts"),
        ("A cut and a shave", f"The packages pair the two, from {P('gentleman')} to {P('sovereign')}.", 'hot-towel-shaves', "About the packages"),
        ("A treatment", f"Mini Facial {P('minifacial')}. Scalp Treatment {P('scalp')}.", 'facials-and-treatments', "About the treatments"),
        ("For a young gentleman", f"The Royal Roots, ages 12 and under, {P('royalroots')}.", 'kids-haircuts', "About kids' cuts"),
        ("For a groom", "The Groom, three visits planned around the wedding date.", 'weddings', "About weddings"),
    ],
    quotes=["Jon D."],
    faq=[
      ("Can I give any service?", "Yes. A certificate can be made out for one service from my menu or a package, or for a dollar amount they can put toward anything, with the name of the person you're giving it to. If a visit costs less than the amount, the rest stays on the certificate for next time."),
      ("How do I get one?", "Buy it right here on this page and it comes to your email the moment you pay, made out with their name and ready to print or to forward. Or call or text me at (848) 230-5995. Printed certificates are also ready at the shop."),
      ("How do I pay?", "Online on this page, by card, Apple Pay or Google Pay. If you'd rather pay in person, call or text me and pick it up at the shop."),
      ("How long is it valid?", "Two years from the purchase date."),
      ("Is the price printed on it?", "No. A certificate for a service names the service, never the price. One for a dollar amount shows the amount, since that's what they have to spend."),
      ("Can I order several, for a team or for clients?", "Yes. Buy each one here, or tell me how many you need and who they're for, and I'll prepare each one with its own name."),
      ("How do they book?", "Online at scissorsbysandy.com, or by call or text to (848) 230-5995, whenever they're ready."),
    ],
    more=['haircuts', 'kids-haircuts', 'hot-towel-shaves', 'facials-and-treatments'],
)
GIFT_JS = """  <script>
  // Buy a gift certificate: the server prices it from Square and returns
  // Square's checkout page. Back from Square, ?bought=GIFT-XXXXXXXX shows the thank-you.
  (function () {
    var $ = function (id) { return document.getElementById(id); };
    var f = $('giftForm'), done = $('giftDone'), sel = $('gService');
    if (!f) return;
    var esc = function (t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
    var EMAIL = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/;
    // A dollar certificate (15 Dec 2026): an amount instead of a service.
    var amtField = $('gAmtField'), amt = $('gAmt');
    function amount() {
      var o = sel.options[sel.selectedIndex], a = o && o.getAttribute('data-amount');
      if (!a) return 0;
      if (a === 'other') { var n = Number(amt.value); return amt.value !== '' && Number.isInteger(n) ? n : NaN; }
      return Number(a);
    }
    var money = function (n) { return '$' + Number(n).toLocaleString('en-US'); };
    function total() {
      var o = sel.options[sel.selectedIndex], a = o && o.getAttribute('data-amount');
      amtField.classList.toggle('hidden', a !== 'other');
      var n = amount();
      $('gTotal').innerHTML = a
        ? (n >= 20 && n <= 1000 ? '<b>Gift certificate, toward any service</b><span>' + esc(money(n)) + '</span>' : '')
        : o && o.value ? '<b>' + esc(o.getAttribute('data-name')) + '</b><span>$' + esc(o.getAttribute('data-price')) + '</span>' : '';
    }
    sel.addEventListener('change', function () { total(); if (sel.options[sel.selectedIndex].getAttribute('data-amount') === 'other') amt.focus(); });
    amt.addEventListener('input', total);
    // A link like /gift-certificates/?service=majesty#buy picks the service.
    var want = new URLSearchParams(location.search).get('service');
    if (want) for (var i = 0; i < sel.options.length; i++) if (sel.options[i].getAttribute('data-slug') === want) sel.selectedIndex = i;
    total();
    function err(m, el) { $('gErr').textContent = m || ''; if (el) el.focus(); return false; }
    f.addEventListener('submit', function (e) {
      e.preventDefault(); err('');
      var d = { action: 'buy', service: sel.value, to: $('gTo').value.trim(), firstName: $('gFn').value.trim(),
        lastName: $('gLn').value.trim(), email: $('gEm').value.trim(), phone: $('gPh').value.trim(),
        message: $('gMsg').value.trim(), website: f.website.value };
      var a = sel.options[sel.selectedIndex].getAttribute('data-amount');
      if (a) {
        d.service = ''; d.amount = amount();
        if (!(d.amount >= 20 && d.amount <= 1000)) return err('Please choose an amount from $20 to $1,000, in whole dollars.', a === 'other' ? amt : sel);
      } else if (!d.service) return err('Please choose a service or an amount.', sel);
      if (!d.to) return err('Please add the name to put on the certificate.', $('gTo'));
      if (!d.firstName) return err('Please add your name.', $('gFn'));
      if (!EMAIL.test(d.email)) return err('Please check your email address, so I can send you the certificate.', $('gEm'));
      var b = $('gBtn'); b.disabled = true; b.textContent = 'Opening checkout\\u2026';
      var o = sel.options[sel.selectedIndex];
      fetch('/api/gift', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (x) {
          if (!x.ok || !x.j.url) throw new Error(x.j.error || "I couldn't open the checkout just now. Please try again, or call or text me at (848) 230-5995.");
          try { sessionStorage.setItem('sbs_gift', JSON.stringify({ ref: x.j.ref, to: d.to, firstName: d.firstName, service: d.amount ? money(d.amount) + ' toward any service' : o.getAttribute('data-name') })); } catch (_) {}
          if (window.gtag) gtag('event', 'gift_checkout', d.amount ? { service: 'amount', value: d.amount } : { service: o.getAttribute('data-slug') });
          location.href = x.j.url;
        })
        .catch(function (x) { err(x.message); b.disabled = false; b.textContent = 'Continue to Payment'; });
    });

    var ref = new URLSearchParams(location.search).get('bought');
    if (!ref || !/^GIFT-[A-Z2-9]{8}$/.test(ref)) return;
    var mine = {}; try { mine = JSON.parse(sessionStorage.getItem('sbs_gift') || '{}'); } catch (_) {}
    if (mine.ref !== ref) mine = {};
    f.classList.add('hidden'); done.classList.remove('hidden');
    done.innerHTML = '<p class="gift-wait">Checking your payment\\u2026</p>';
    // Jump straight to the thank-you. 'instant': the site scrolls smoothly, and a
    // smooth scroll gets cut short while the page is still loading.
    var sec = $('buy'), toBuy = function () { if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'instant', block: 'start' }); };
    toBuy(); if (document.readyState !== 'complete') window.addEventListener('load', toBuy, { once: true });
    var tries = 0;
    function thanks(r) {
      var who = r.firstName || mine.firstName, svc = r.service || mine.service, to = r.to || mine.to;
      done.innerHTML = '<h3>Thank you' + (who ? ', ' + esc(who) : '') + '.</h3>' +
        '<p>Your gift certificate' + (svc ? ' for <b>' + esc(svc) + '</b>' : '') + (to ? ', made out to <b>' + esc(to) + '</b>,' : '') +
        ' is paid. It&rsquo;s on its way to your inbox now, ready to print or forward.</p>' +
        '<p>Don&rsquo;t see it in a few minutes? Check your spam folder, or text me at <a href="sms:+18482305995">(848) 230-5995</a>.</p>' +
        '<p><a class="btn btn-line-dark" href="/gift-certificates/#buy">Buy Another</a></p>';
      toBuy();
      if (window.gtag && !mine.counted) { gtag('event', 'gift_purchase', { service: svc || '' }); try { mine.counted = true; sessionStorage.setItem('sbs_gift', JSON.stringify(mine)); } catch (_) {} }
    }
    function notYet() {
      done.innerHTML = '<p>I don&rsquo;t see the payment yet. If you finished paying, you&rsquo;ll get an email from me shortly. ' +
        'If you didn&rsquo;t, you can try again below, or call or text me at <a href="tel:+18482305995">(848) 230-5995</a>.</p>';
      f.classList.remove('hidden'); $('gBtn').disabled = false;
    }
    (function check() {
      fetch('/api/gift', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'status', ref: ref }) })
        .then(function (r) { return r.json(); })
        .then(function (r) { if (r && r.paid) return thanks(r); if (++tries < 20) setTimeout(check, 3000); else notYet(); })
        .catch(function () { if (++tries < 20) setTimeout(check, 3000); else notYet(); });
    })();
  })();
  </script>"""

BY = {p['slug']: p for p in PAGES}
LABEL = {'haircuts': "Haircuts", 'kids-haircuts': "Kids' Haircuts", 'hot-towel-shaves': "Hot Towel Shaves",
         'facials-and-treatments': "Facials & Treatments", 'weddings': "Weddings"}
BLURB = {'haircuts': "Scissor cuts, fades, crew cuts and kids' cuts, every one with a wash.",
         'kids-haircuts': "A wash and a patient, unhurried cut for ages 12 and under.",
         'hot-towel-shaves': "Hot towel straight-razor shaves, beard shaping, and cut and shave packages.",
         'facials-and-treatments': "The 30-minute mini facial, scalp treatment and waxing.",
         'weddings': "A trial cut, a wedding-week visit and a day-before touch-up."}
LABEL['gift-certificates'] = "Gift Certificates"
LABEL['meet-sandy'] = "Meet Sandy"
BLURB['meet-sandy'] = "The barber behind the chair."

# ---------------------------------------------------------------- helpers

def nav_items(current=None):
    """The menu on every generated page: Home, each service page, Gifts, Visit.
    The page you are on is marked aria-current. One definition so the pages never differ.
    (The homepage menu is hand-written in site/index.html and links to its own sections.)"""
    items = ([('/', 'Home')] + [(f"/{q['slug']}/", q['nav']) for q in PAGES if not q.get('about')]
             + [('/gift-certificates/', 'Gifts'), ('/#visit', 'Visit')])
    # Booking leads the menu on every page.
    book = '    <li class="nav-book"><a href="/book.html" data-booksy>Book</a></li>\n'
    return book + '\n'.join(f'    <li><a href="{h}"{" aria-current=\"page\"" if h == current else ""}>{t}</a></li>'
                     for h, t in items)

def esc(t): return html.escape(t, quote=False)

# Reviews quoted on a service page but not on the homepage. Copied word for word
# from Google (trimmed to whole sentences only, never reworded); the name is how
# the homepage credits reviewers, first name and last initial, or the reviewer's
# Google handle when that is all they give.
PAGE_REVIEWS = {
    "Joselyn C.": "I brought both of my boys in for haircuts, and I don’t think their hair has ever looked this good! One needed his haircut entirely with scissors, and the other with clippers and scissors, and she did such an amazing job with both. I’m usually very picky when it comes to their haircuts, so finding someone who gets it right means so much to me.",
    "Boardwalk Runner": "I’ve been going to Sandy for over two years, and I wouldn’t trust anyone else with my hair. From the haircut to the scalp massage, shave, facial, and attention to every detail, it’s an experience, not just an appointment. She uses great products, takes pride in her work, and it shows every time I leave.",
    "Esdras V.": "Sandy is a true master of her craft, and her dedication to the art of barbering is evident in every single detail of her work. It is incredibly difficult to find a professional today who is willing to take the necessary time to perform every cut to absolute perfection, but Sandy does exactly that without fail.",
}

def text(h_): return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', h_))).strip()

def pic(cls, base, big, alt, ratio, sizes):
    """Lazy-loaded responsive photo: 480w for phones/1x screens, a larger file for sharp screens."""
    h = round(480 / ratio)
    return (f'<img class="{cls}" src="/photos/{base}-480.webp" srcset="/photos/{base}-480.webp 480w, '
            f'/photos/{base}-{big}.webp {big}w" sizes="{sizes}" width="480" height="{h}" '
            f'alt="{html.escape(alt)}" loading="lazy" decoding="async">')

def item(s, photo=None, ratio=3/2):
    href, href_attrs = booking.link(D, s)
    ds = f' data-service="{s["id"]}"' if s.get('variantId') else ''
    save = f' <span class="item-save">Save ${s["save"]}</span>' if s.get('save') else ''
    img = ('      ' + pic('item-pic sq' if ratio == 1 else 'item-pic', *photo, ratio, '(max-width:820px) 92vw, 480px') + '\n') if photo else ''
    return ('      <div class="item">\n' + img +
            f'      <div class="item-line"><span class="item-name">{s["name"]}</span>'
            f'<span class="leader" aria-hidden="true"></span><span class="item-price">${s["price"]}</span></div>\n'
            f'      <p class="item-dur">{s["minutes"]} min{save}</p>\n'
            f'      <p>{s["desc"]}</p>\n'
            f'      <a class="book-link" data-booksy{ds} href="{href}"{href_attrs}>Book this service &rarr;</a>\n'
            '    </div>')

def grab(h_, pat, what):
    m = re.search(pat, h_, re.S)
    if not m: raise SystemExit(f"build_pages: could not find the {what} on the homepage")
    return m.group(1) if m.groups() else m.group(0)

EXTRA_CSS = """
  /* ===== service pages (generated by pricing/build_pages.py) ===== */
  .item-pic{display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;margin:0 0 1rem;border:1px solid rgba(162,126,60,.45)}
  .item-pic.sq{aspect-ratio:1/1}
  .guide-fig{max-width:560px;margin:0 auto 2rem;border:1px solid rgba(162,126,60,.45);background:#fff;padding:.5rem}
  .guide-fig img{display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover}
  .guide-fig figcaption{text-align:center;font-family:var(--serif);font-style:italic;font-size:.95rem;color:var(--ink-soft);padding:.6rem .4rem .2rem}
  .guide-grid div .g-pic{display:block;width:calc(100% + 2.8rem);height:auto;max-width:none;margin:-1.5rem -1.4rem 1.1rem;aspect-ratio:4/3;object-fit:cover;border-bottom:1px solid rgba(162,126,60,.45)}
  body.sub .topstack{position:sticky;top:0}
  .crumbs{font-size:.7rem;letter-spacing:.18em;text-transform:uppercase;color:#c9cfd4;margin-bottom:1.6rem}
  .crumbs a{color:var(--gold);text-decoration:none}
  .page-hero{position:relative;overflow:hidden;text-align:center;color:var(--cream);
    padding:4.6rem 7vw 4.2rem;border-bottom:5px solid var(--gold-deep);
    background:radial-gradient(ellipse 70% 60% at 50% 0%, var(--navy-lift) 0%, rgba(44,84,122,0) 70%),
      linear-gradient(180deg,var(--navy) 0%,var(--navy-deep) 100%)}
  .page-hero img.mark{width:64px;height:auto;aspect-ratio:1;display:block;margin:0 auto 1.2rem;
    filter:drop-shadow(0 3px 14px rgba(0,0,0,.30))}
  .page-hero h1{font-size:clamp(1.7rem,5vw,3.1rem);letter-spacing:.16em;margin-bottom:.5rem;line-height:1.2}
  .page-hero .where{display:block;font-family:var(--sans);font-weight:300;font-size:.34em;letter-spacing:.42em;
    color:#cfd6db;-webkit-text-fill-color:#cfd6db;margin-top:.7rem}
  .page-hero .tagline{margin-bottom:1.6rem}
  .page-intro{max-width:60ch;margin:0 auto 2.2rem;font-family:var(--serif);font-size:1.22rem;line-height:1.7;color:var(--cream)}
  .page-hero .cta-row{margin-top:.2rem}
  .guide{background:var(--cream);border-top:5px solid var(--gold-deep);border-bottom:5px solid var(--gold-deep)}
  body.sub #meet{border-bottom:0}
  .guide-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:1.6rem;max-width:1080px;margin:0 auto}
  .guide-grid div{background:#fff;border:1px solid rgba(162,126,60,.45);padding:1.5rem 1.4rem;min-width:0}
  .guide-grid h3{font-family:var(--serif);font-weight:600;font-size:1.2rem;letter-spacing:.06em;color:var(--ink);margin-bottom:.45rem}
  .guide-grid p{font-size:.95rem;color:var(--ink-soft);line-height:1.65}
  .menu .cat-lead{text-align:center;margin:-1rem auto 1.6rem;font-family:var(--serif);font-style:italic;font-size:1.05rem;color:var(--ink-soft);max-width:60ch}
  .quote-grid.one{grid-template-columns:minmax(0,640px);justify-content:center}
  .quote-grid.two{grid-template-columns:repeat(2,minmax(0,1fr));max-width:900px}
  @media (max-width:900px){ .quote-grid.two{grid-template-columns:1fr} }
  .quote-grid.three{grid-template-columns:repeat(3,minmax(0,1fr))}
  @media (max-width:900px){ .quote-grid.three{grid-template-columns:1fr} }
  .visit-strip{text-align:center}
  .more-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.4rem;max-width:860px;margin:0 auto}
  @media (max-width:820px){ .more-grid{grid-template-columns:1fr;max-width:520px} }
  .more-grid a{display:block;text-decoration:none;border:1px solid rgba(162,126,60,.55);padding:1.4rem 1.3rem;background:#fff;transition:border-color .2s,transform .2s}
  .more-grid a:hover{border-color:var(--gold-deep);transform:translateY(-2px)}
  .more-grid b{display:block;font-family:var(--serif);font-weight:600;font-size:1.2rem;letter-spacing:.08em;color:var(--ink);margin-bottom:.3rem}
  .more-grid span{font-size:.9rem;color:var(--ink-soft)}
  #more{background:var(--cream);border-top:5px solid var(--gold-deep)}
  /* gift certificates page */
  .cert-hero{max-width:760px;margin:0 auto}
  .cert-pair{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1.6rem;max-width:1140px;margin:2.2rem auto 0}
  @media (max-width:900px){ .cert-pair{grid-template-columns:1fr;max-width:520px} }
  .cert-hero img,.cert-pair img{display:block;width:100%;height:auto;border-radius:3px;box-shadow:0 12px 32px rgba(14,26,38,.30)}
  .cert-hero figcaption,.cert-pair figcaption{text-align:center;margin-top:.9rem;font-size:.92rem;color:var(--ink-soft)}
  .cert-note{max-width:60ch;margin:2.4rem auto 0;text-align:center;font-family:var(--serif);font-style:italic;font-size:1.1rem;color:var(--ink-soft)}
  /* gift certificates: buy online */
  .hero-call{margin-top:1.1rem;font-size:.9rem;color:var(--cream-soft)}
  .hero-call a{color:var(--gold);text-decoration:none;border-bottom:1px solid rgba(248,208,148,.5)}
  #buy{background:var(--cream);border-top:5px solid var(--gold-deep);scroll-margin-top:110px}
  #buy .hidden{display:none}
  .gift-form,.gift-done{max-width:460px;margin:0 auto;background:#fff;border:1px solid rgba(162,126,60,.45);padding:1.6rem 1.4rem}
  .gift-form .field{margin-bottom:1.05rem}
  .gift-form label{display:block;font-size:.62rem;letter-spacing:.2em;text-transform:uppercase;color:var(--gold-text);margin-bottom:.4rem}
  .gift-form label .opt{letter-spacing:.05em;text-transform:none;color:var(--ink-soft)}
  .gift-form input,.gift-form select,.gift-form textarea{width:100%;padding:.75rem .85rem;border:1px solid rgba(22,41,60,.25);border-radius:0;
    background:#fff;font-family:var(--sans);font-size:1rem;font-weight:300;color:var(--ink);-webkit-appearance:none;appearance:none}
  .gift-form select{background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%237F622F' stroke-width='1.6'/%3E%3C/svg%3E") no-repeat right .9rem center;padding-right:2.4rem}
  .gift-form input:focus,.gift-form select:focus,.gift-form textarea:focus{outline:none;border-color:var(--gold-deep);box-shadow:0 0 0 3px rgba(248,208,148,.3)}
  .gift-form .two{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}
  @media (max-width:380px){ .gift-form .two{grid-template-columns:1fr;gap:0} }
  .gift-form .field-hint{font-size:.78rem;color:var(--ink-soft);margin-top:.3rem;line-height:1.4}
  .gift-form .hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
  .gift-total{display:flex;justify-content:space-between;gap:1rem;align-items:baseline;border-top:1px solid rgba(162,126,60,.35);padding:.9rem 0 1rem;font-family:var(--serif);font-size:1.2rem;color:var(--ink)}
  .gift-total:empty{display:none}
  .gift-total span{font-weight:600}
  .gift-form .btn{width:100%;border:0;cursor:pointer;font-family:var(--sans)}
  .gift-form .btn:disabled{opacity:.6;cursor:default}
  .gift-err{color:#9b2c2c;font-size:.88rem;margin-top:.7rem;line-height:1.45}
  .gift-err:empty{display:none}
  .gift-fine{font-size:.78rem;color:var(--ink-soft);margin-top:.9rem;line-height:1.5;text-align:center}
  .gift-done{text-align:center;margin-bottom:1.4rem}
  .gift-done h3{font-family:var(--serif);font-weight:600;font-size:1.7rem;color:var(--navy);margin-bottom:.6rem}
  .gift-done p{margin-bottom:.8rem;line-height:1.6;color:var(--ink)}
  .gift-done .btn-line-dark{display:inline-block;padding:.8rem 1.8rem;border:1px solid var(--navy);color:var(--navy);text-decoration:none;letter-spacing:.2em;text-transform:uppercase;font-size:.72rem}
  .gift-wait{font-style:italic;color:var(--ink-soft)}
  .guide-grid.steps{counter-reset:step}
  .guide-grid.steps div{counter-increment:step}
  .guide-grid.steps h3::before{content:counter(step) ". ";color:var(--gold-deep)}
  #ideas .guide-grid{grid-template-columns:repeat(3,minmax(0,1fr));max-width:960px}
  @media (max-width:820px){ #ideas .guide-grid{grid-template-columns:repeat(2,minmax(0,1fr))} }
  @media (max-width:520px){ #ideas .guide-grid{grid-template-columns:1fr} }
  #ideas .guide-grid div{background:var(--cream);display:flex;flex-direction:column}
  #ideas .guide-grid p{flex:1}
  #ideas .guide-grid a{margin-top:.9rem;color:var(--gold-text);text-decoration:none;letter-spacing:.14em;text-transform:uppercase;font-size:.7rem;
    border-bottom:1px solid rgba(162,126,60,.5);padding-bottom:2px;align-self:flex-start}
  #ideas .guide-grid a:hover{color:var(--navy)}
  #film{background:linear-gradient(180deg,var(--navy) 0%,var(--navy-deep) 100%);border-top:5px solid var(--gold-deep)}
  #film .sec-head{color:var(--cream)}
  #film .sec-sub{color:var(--gold)}
  .yt{position:relative;display:block;max-width:860px;margin:0 auto;aspect-ratio:16/9;background:#000;border:1px solid var(--gold-deep);overflow:hidden}
  .yt img,.yt iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;object-fit:cover}
  .yt-play{position:absolute;left:50%;top:50%;width:84px;height:84px;margin:-42px 0 0 -42px;border-radius:50%;
    background:rgba(14,26,38,.78);border:2px solid var(--gold);transition:transform .2s,background .2s}
  .yt-play::after{content:"";position:absolute;left:33px;top:25px;border-style:solid;border-width:17px 0 17px 26px;border-color:transparent transparent transparent var(--gold)}
  .yt:hover .yt-play,.yt:focus-visible .yt-play{transform:scale(1.06);background:rgba(14,26,38,.9)}
  @media (max-width:599px){
    .page-hero{padding:3.4rem 6vw 3.4rem}
    .page-hero h1{letter-spacing:.08em}
    .page-hero .where{letter-spacing:.24em;font-size:.4em}
    .page-intro{font-size:1.08rem}
    .page-hero .cta-row .btn{font-size:.72rem;padding:.85rem 1.3rem}
  }
"""

def build():
    home = open(os.path.join(SITE, 'index.html'), encoding='utf-8').read()
    css = grab(home, r'<style>(.*?)</style>', 'stylesheet')
    promo = grab(home, r'(<div class="promo-bar">.*?</div>)', 'promo bar')
    ga = grab(home, r'(<!-- Google Analytics 4 -->\s*<script>.*?</script>)', 'analytics block')
    hours = grab(home, r'<h3 class="visit-h">Hours</h3>\s*<p>(.*?)</p>', 'hours')
    footer = grab(home, r'(<footer>.*?</footer>)', 'footer')
    fonts = '\n'.join(re.findall(r'<link rel="preload" href="/fonts/[^"]+" as="font"[^>]*>', home))
    if fonts.count('<link') != 2: raise SystemExit("build_pages: expected two font preload links on the homepage")
    footer = footer.replace('href="#top"', 'href="/"')
    out = []
    for p in PAGES:
        url = f"{BASE}/{p['slug']}/"
        # ---- services
        menu = ['  <div class="menu">']
        offers = []
        for gname, ids, note in p['groups']:
            menu.append(f'    <h3>{gname}</h3>')
            if note and p.get('wedding'): menu.append(f'    <p class="cat-lead">{note}</p>')
            menu.append('    <div class="cat-items">')
            for i in ids:
                menu.append(item(SVC[i], p.get('pics', {}).get(i), p.get('pic_ratio', 3/2)))
                offers.append({"@type": "Offer", "name": text(SVC[i]['name']), "price": str(SVC[i]['price']),
                               "priceCurrency": "USD",
                               # A bookable service points at its own booking link; wedding
                               # packages are arranged by call or text, so they keep the page.
                               "url": f"{BASE}/book.html?service={i}" if i in BOOKABLE else url})
            menu.append('    </div>')
            if note and not p.get('wedding'): menu.append(f'    <p class="cat-note">{note}</p>')
        menu.append('  </div>')
        # ---- guide
        gt, gitems = p['guide']
        gp = p.get('guide_pics') or [None] * len(gitems)
        if len(gp) != len(gitems): raise SystemExit(f"build_pages: {p['slug']} guide_pics must match its guide cards")
        guide = '\n'.join(f'    <div>{pic("g-pic", *ph, 4/3, "(max-width:700px) 92vw, 340px") if ph else ""}<h3>{esc(a)}</h3><p>{esc(b)}</p></div>'
                           for (a, b), ph in zip(gitems, gp))
        gf = p.get('guide_fig')
        gfig = (f'  <figure class="guide-fig">{pic("", gf[0], gf[1], gf[2], 4/3, "(max-width:600px) 92vw, 540px").replace(chr(32)+"class=\"\"", "")}'
                f'<figcaption>{esc(gf[3])}</figcaption></figure>\n') if gf else ''
        # ---- quotes
        qcls = {1: 'one', 3: 'three'}.get(len(p['quotes']), 'two')
        def quote(name):  # verbatim from the homepage (or PAGE_REVIEWS), so a review is never reworded
            m = re.search(r'<blockquote>((?:(?!<blockquote>).)*?)</blockquote>\s*<(?:cite|figcaption)>' + re.escape(name), home, re.S)
            if m: return m.group(1).strip()
            if name in PAGE_REVIEWS: return esc(PAGE_REVIEWS[name])
            raise SystemExit(f"build_pages: review by {name} not found on the homepage or in PAGE_REVIEWS")
        quotes = '\n'.join(f'    <div class="quote">\n      <div class="stars">★★★★★</div>\n'
                           f'      <blockquote>{quote(c)}</blockquote>\n      <cite>{esc(c)}</cite>\n    </div>'
                           for c in p['quotes'])
        # ---- faq (visible text and schema built from the SAME strings, so they can't drift)
        faq_html = '\n'.join(f'      <details class="faq-item">\n        <summary>{esc(q)}</summary>\n'
                             f'        <p>{esc(a)}</p>\n      </details>' for q, a in p['faq'])
        faq_ld = {"@context": "https://schema.org", "@type": "FAQPage",
                  "mainEntity": [{"@type": "Question", "name": q,
                                  "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in p['faq']]}
        svc_ld = {"@context": "https://schema.org", "@type": "Service",
                  "name": f"{text(p['h1'])} in {p['where']}", "url": url,
                  "description": p['desc'],
                  "provider": {"@type": "BarberShop", "@id": BASE + "/#barbershop", "name": "Scissors by Sandy",
                               "url": BASE + "/", "telephone": "+18482305995",
                               "address": {"@type": "PostalAddress", "streetAddress": "3813 US 9 North, Suite 101",
                                           "addressLocality": "Old Bridge", "addressRegion": "NJ",
                                           "postalCode": "08857", "addressCountry": "US"}},
                  "areaServed": ["Old Bridge, NJ", "Matawan, NJ", "Marlboro, NJ", "Manalapan, NJ",
                                 "Monroe Township, NJ", "East Brunswick, NJ", "Sayreville, NJ", "Aberdeen, NJ"],
                  "offers": offers}
        if p.get('about'):   # a page about a person, not a service for sale
            svc_ld = {"@context": "https://schema.org", "@type": "AboutPage", "name": p['title'], "url": url, "description": p['desc'],
                      "mainEntity": {"@type": "Person", "name": "Sandra Mordan", "alternateName": "Sandy Mordan",
                                     "jobTitle": "Master Barber", "gender": "https://schema.org/Female",
                                     "image": BASE + "/sandy-mordan.jpg", "knowsLanguage": ["en", "es"],
                                     "sameAs": ["https://www.linkedin.com/in/sandy-mordan-a08013422"],
                                     "worksFor": svc_ld["provider"]}}
        crumbs_ld = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": BASE + "/"},
            {"@type": "ListItem", "position": 2, "name": LABEL[p['slug']], "item": url}]}
        ld = '\n'.join(f'<script type="application/ld+json">\n{json.dumps(x, indent=2, ensure_ascii=False)}\n</script>'
                       for x in (svc_ld, crumbs_ld, faq_ld))
        # ---- nav
        nav = nav_items("/" + p["slug"] + "/")
        # ---- wedding packages block (wedding page only), copied from the homepage so the two never differ
        wed = ''
        if p.get('wedding'):
            wed = grab(home, r'(<div class="wed-grid">.*?</div>\s*</div>)\s*<div class="wed-know">', 'wedding packages')
            wed = ('<section id="weddings" aria-label="Wedding packages">\n'
                   '  <h2 class="sec-head">The Packages</h2>\n  <p class="sec-sub">Booked by call or text</p>\n  '
                   + wed + '\n  <div class="wed-cta"><a class="btn btn-gold" href="tel:+18482305995">'
                   'Call or Text (848) 230-5995 to Plan Your Date</a></div>\n</section>\n')
        more = '\n'.join(f'    <a href="/{s}/"><b>{esc(LABEL[s])}</b><span>{esc(BLURB[s])}</span></a>' for s in p['more'])
        book_btn = ('<a class="btn btn-gold" href="tel:+18482305995">Call or Text to Plan</a>\n'
                    f'    <a class="btn btn-line" href="#services">Groomsmen Services</a>') if p.get('wedding') else \
                   (f'<a class="btn btn-gold" href="{BOOK_GENERAL}" data-booksy{BOOK_GENERAL_ATTRS}>Book Online</a>\n'
                    '    <a class="btn btn-line" href="tel:+18482305995">Call or Text</a>')
        svc_head = 'Groomsmen Services' if p.get('wedding') else 'Services &amp; Pricing'
        svc_sub = 'Bookable online' if p.get('wedding') else 'Every price, every duration'
        services = f'''<section id="services">
  <h2 class="sec-head">{svc_head}</h2>
  <p class="sec-sub">{svc_sub}</p>
  <p class="responders">First responders get $5 off their total, every visit.</p>
{chr(10).join(menu)}
</section>'''
        if p.get('about'):
            bio = chr(10).join(f'      <p>{esc(b)}</p>' for b in p['bio'])
            services = f'''<section id="meet">
  <h2 class="sec-head">Meet Sandy</h2>
  <p class="sec-sub">Master Barber &amp; Owner</p>
  <div class="bio-wrap">
    <figure class="bio-photo">
      <picture><source srcset="/sandy-mordan.webp" type="image/webp"><img src="/sandy-mordan.jpg" alt="Sandy Mordan, female master barber and owner of Scissors by Sandy in Old Bridge, NJ" width="640" height="800" loading="lazy" decoding="async"></picture>
    </figure>
    <div class="bio">
{bio}
      <div class="sig-rule" aria-hidden="true"><span class="dia"></span></div>
      <div class="sig">Sandra Mordan</div>
      <div class="sig-title">Master Barber &amp; Owner</div>
    </div>
  </div>
</section>'''
        page = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<!-- GENERATED by pricing/build_pages.py from prices.json and site/index.html. Do not edit by hand. -->
<title>{esc(p['title'])}</title>
  <link rel="canonical" href="{url}">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
  <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <meta name="theme-color" content="#16293C">
  <link rel="manifest" href="/manifest.webmanifest">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="SBS">
  <meta name="apple-mobile-web-app-status-bar-style" content="black">
  <meta name="description" content="{html.escape(p['desc'])}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Scissors by Sandy">
  <meta property="og:url" content="{url}">
  <meta property="og:title" content="{html.escape(p['title'])}">
  <meta property="og:description" content="{html.escape(p['desc'])}">
  <meta property="og:image" content="{BASE}/og-image.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Scissors by Sandy, Master Barber, Old Bridge NJ">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{html.escape(p['title'])}">
  <meta name="twitter:description" content="{html.escape(p['desc'])}">
  <meta name="twitter:image" content="{BASE}/og-image.jpg">
  <link rel="preconnect" href="https://www.googletagmanager.com">
{fonts}
{ld}
<style>{css}{EXTRA_CSS}</style>
{ga}
</head>
<body class="sub">

<div class="topstack">
  {promo}
<nav aria-label="Main">
  <a class="nav-brand gold-grad" href="/">SCISSORS BY SANDY</a>
  <ul>
{nav}
  </ul>
</nav>
</div>

<header class="page-hero" id="top">
  <p class="crumbs"><a href="/">Home</a> &rsaquo; {esc(LABEL[p['slug']])}</p>
  <picture><source srcset="/sbs-emblem.webp" type="image/webp"><img class="mark" src="/sbs-emblem.png" alt="Scissors by Sandy emblem" width="230" height="230" decoding="async"></picture>
  <h1 class="gold-grad">{esc(p['h1'])} <span class="where">in {esc(p['where'])}</span></h1>
  <p class="tagline">{esc(p['tag'])}</p>
  <p class="page-intro">{esc(p['intro'])}</p>
  <div class="cta-row">
    {book_btn}
  </div>
  <p class="book-help">Trouble booking online? Call or text me at {TEL}</p>
</header>

<main id="main">
{wed}{services}

<section class="guide" id="guide">
  <h2 class="sec-head">{esc(gt)}</h2>
  <p class="sec-sub">{esc(p['guide_sub'])}</p>
{gfig}  <div class="guide-grid">
{guide}
  </div>
</section>

<section id="words">
  <h2 class="sec-head">What Clients Say</h2>
  <p class="sec-sub">Rated 5.0 stars on Google</p>
  <div class="quote-grid {qcls}">
{quotes}
  </div>
  <p class="quote-note">Read every review on <a href="https://search.google.com/local/reviews?placeid=ChIJv508gQTPw4kRJdMmGQk01zw" target="_blank" rel="noopener">Google</a></p>
</section>

<section id="faq">
  <h2 class="sec-head">Common Questions</h2>
  <div class="faq-wrap">
{faq_html}
  </div>
</section>

<section id="visit" class="visit-strip">
  <h2 class="sec-head">Visit the Shop</h2>
  <p class="sec-sub">By appointment only</p>
  <div class="visit-grid">
    <div>
      <h3 class="visit-h">Location</h3>
      <p>The Shoppes at Old Bridge<br>3813 US 9 North, Suite 101<br>Old Bridge, NJ 08857</p>
      <p style="margin-top:.6rem"><a href="https://www.google.com/maps/search/?api=1&amp;query=Scissors+by+Sandy+Old+Bridge+NJ&amp;query_place_id=ChIJv508gQTPw4kRJdMmGQk01zw" target="_blank" rel="noopener" style="color:var(--gold-text);letter-spacing:.12em;text-transform:uppercase;font-size:.8rem">Get Directions &rarr;</a></p>
    </div>
    <div>
      <h3 class="visit-h">Hours</h3>
      <p>{hours}</p>
    </div>
    <div>
      <h3 class="visit-h">Book</h3>
      <p><a class="btn btn-gold" href="{BOOK_GENERAL}" style="font-size:.72rem;padding:.75rem 1.8rem" data-booksy{BOOK_GENERAL_ATTRS}>Book Online</a></p>
      <p style="margin-top:.9rem">{TEL}</p>
      <p style="margin-top:.3rem;font-size:.85rem">Or call / text for an appointment, or if online booking gives you trouble</p>
    </div>
  </div>
</section>

<section id="more">
  <h2 class="sec-head">Also in the Chair</h2>
  <p class="sec-sub">More from the suite</p>
  <div class="more-grid">
{more}
  </div>
</section>
</main>

{footer}
</body>
</html>
"""
        d = os.path.join(SITE, p['slug']); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(page)
        out.append(f"site/{p['slug']}/index.html")

    # ------------------------------------------------------------ gift certificates page
    g = GIFT; gurl = f"{BASE}/{g['slug']}/"
    gquotes = '\n'.join(f'    <div class="quote">\n      <div class="stars">★★★★★</div>\n'
                        f'      <blockquote>{quote(c)}</blockquote>\n      <cite>{esc(c)}</cite>\n    </div>' for c in g['quotes'])
    gsteps = '\n'.join(f'    <div><h3>{esc(a)}</h3><p>{esc(b_)}</p></div>' for a, b_ in g['steps'])
    gideas = '\n'.join(f'    <div><h3>{esc(a)}</h3><p>{esc(b_)}</p><a href="/{s}/">{esc(l)} &rarr;</a></div>' for a, b_, s, l in g['ideas'])
    gfaq = '\n'.join(f'      <details class="faq-item">\n        <summary>{esc(q)}</summary>\n'
                     f'        <p>{esc(a)}</p>\n      </details>' for q, a in g['faq'])
    gmore = '\n'.join(f'    <a href="/{s}/"><b>{esc(LABEL[s])}</b><span>{esc(BLURB[s])}</span></a>' for s in g['more'])
    # The service list for Buy Online comes from the booking page's own menu,
    # which carries each service's Square id. The server re-prices from Square.
    bk = open(os.path.join(SITE, 'book.html'), encoding='utf-8').read()
    cats = json.loads(re.search(r'const CATS = (\[.*?\]);\n', bk, re.S).group(1))
    gopts = '\n'.join(
        f'        <optgroup label="{html.escape(html.unescape(c["name"]))}">\n' + '\n'.join(
            f'          <option value="{s_["var"]}" data-slug="{s_["id"]}" data-name="{html.escape(s_["name"])}" data-price="{s_["price"]}">'
            f'{esc(s_["name"])}, ${s_["price"]}</option>' for s_ in c['services']) + '\n        </optgroup>'
        for c in cats)
    gift_js = GIFT_JS
    gnav = nav_items('/gift-certificates/')
    shop = {"@type": "BarberShop", "@id": BASE + "/#barbershop", "name": "Scissors by Sandy", "url": BASE + "/",
            "telephone": "+18482305995",
            "address": {"@type": "PostalAddress", "streetAddress": "3813 US 9 North, Suite 101", "addressLocality": "Old Bridge",
                        "addressRegion": "NJ", "postalCode": "08857", "addressCountry": "US"}}
    gld = '\n'.join(f'<script type="application/ld+json">\n{json.dumps(x, indent=2, ensure_ascii=False)}\n</script>' for x in (
        {"@context": "https://schema.org", "@type": "Service", "name": "Barber Gift Certificates in Old Bridge, NJ",
         "url": gurl, "description": g['desc'], "provider": shop},
        {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": BASE + "/"},
            {"@type": "ListItem", "position": 2, "name": "Gift Certificates", "item": gurl}]},
        {"@context": "https://schema.org", "@type": "VideoObject", "name": "The Gift He'll Actually Use: Scissors by Sandy Gift Certificates",
         "description": "A short film about giving a hot towel straight-razor shave or a haircut at Scissors by Sandy, a private one-chair barber suite in Old Bridge, NJ.",
         "thumbnailUrl": BASE + "/gift-video-poster.webp", "uploadDate": YT_UPLOADED, "duration": "PT23S",
         "embedUrl": f"https://www.youtube.com/embed/{YT_ID}", "contentUrl": f"https://www.youtube.com/watch?v={YT_ID}"},
        {"@context": "https://schema.org", "@type": "FAQPage",
         "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in g['faq']]}))
    gpage = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<!-- GENERATED by pricing/build_pages.py from prices.json and site/index.html. Do not edit by hand. -->
<title>{esc(g['title'])}</title>
  <link rel="canonical" href="{gurl}">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
  <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <meta name="theme-color" content="#16293C">
  <link rel="manifest" href="/manifest.webmanifest">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="SBS">
  <meta name="apple-mobile-web-app-status-bar-style" content="black">
  <meta name="description" content="{html.escape(g['desc'])}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Scissors by Sandy">
  <meta property="og:url" content="{gurl}">
  <meta property="og:title" content="{html.escape(g['title'])}">
  <meta property="og:description" content="{html.escape(g['desc'])}">
  <meta property="og:image" content="{BASE}/og-image.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Scissors by Sandy, Master Barber, Old Bridge NJ">
  <meta property="og:locale" content="en_US">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{html.escape(g['title'])}">
  <meta name="twitter:description" content="{html.escape(g['desc'])}">
  <meta name="twitter:image" content="{BASE}/og-image.jpg">
  <link rel="preconnect" href="https://www.googletagmanager.com">
{fonts}
{gld}
<style>{css}{EXTRA_CSS}</style>
{ga}
</head>
<body class="sub">

<div class="topstack">
  {promo}
<nav aria-label="Main">
  <a class="nav-brand gold-grad" href="/">SCISSORS BY SANDY</a>
  <ul>
{gnav}
  </ul>
</nav>
</div>

<header class="page-hero" id="top">
  <p class="crumbs"><a href="/">Home</a> &rsaquo; Gift Certificates</p>
  <picture><source srcset="/sbs-emblem.webp" type="image/webp"><img class="mark" src="/sbs-emblem.png" alt="Scissors by Sandy emblem" width="230" height="230" decoding="async"></picture>
  <h1 class="gold-grad">{esc(g['h1'])} <span class="where">in {esc(g['where'])}</span></h1>
  <p class="tagline">{esc(g['tag'])}</p>
  <p class="page-intro">{esc(g['intro'])}</p>
  <div class="cta-row">
    <a class="btn btn-gold" data-gift="buy" href="#buy">Buy a Gift Certificate</a>
    <a class="btn btn-line" data-gift="text" href="{SMS_GIFT}">Text Sandy</a>
  </div>
  <p class="hero-call">Or call me at <a data-gift="call" href="tel:+18482305995">(848) 230-5995</a></p>
</header>

<main id="main">
<section id="certificate">
  <h2 class="sec-head">The Certificate</h2>
  <p class="sec-sub">A service or an amount, with their name on it</p>
  <figure class="cert-hero">
    <img src="/gift-certificate-majesty.webp?v=2" srcset="/gift-certificate-majesty-720.webp 720w, /gift-certificate-majesty.webp?v=2 1200w" sizes="(max-width:820px) 92vw, 760px" alt="Scissors by Sandy gift certificate for The Majesty Hot Towel Straight-Razor Shave, made out to The Groom" width="1200" height="742" decoding="async">
    <figcaption>The Majesty Hot Towel Straight-Razor Shave. Printed certificates like this one are ready at the shop.</figcaption>
  </figure>
  <div class="cert-pair">
    <figure>
      <img src="/gift-certificate-executive.webp?v=2" srcset="/gift-certificate-executive-720.webp 720w, /gift-certificate-executive.webp?v=2 1200w" sizes="(max-width:900px) min(92vw, 520px), 360px" alt="Gift certificate for The Executive haircut, made out to Dad" width="1200" height="742" loading="lazy" decoding="async">
      <figcaption>The Executive, made out to Dad.</figcaption>
    </figure>
    <figure>
      <img src="/gift-certificate-sovereign.webp?v=2" srcset="/gift-certificate-sovereign-720.webp 720w, /gift-certificate-sovereign.webp?v=2 1200w" sizes="(max-width:900px) min(92vw, 520px), 360px" alt="Gift certificate for The Sovereign cut and shave package, made out to Grandpa" width="1200" height="742" loading="lazy" decoding="async">
      <figcaption>The Sovereign, a cut and shave package, made out to Grandpa.</figcaption>
    </figure>
    <figure>
      <img src="/gift-certificate-amount.webp" srcset="/gift-certificate-amount-720.webp 720w, /gift-certificate-amount.webp 1200w" sizes="(max-width:900px) min(92vw, 520px), 360px" alt="Gift certificate for $100 toward any haircut, shave or treatment, made out to My Brother" width="1200" height="742" loading="lazy" decoding="async">
      <figcaption>$100 toward anything on my menu, made out to My Brother.</figcaption>
    </figure>
  </div>
  <p class="cert-note">These are samples. Yours carries its own number, the name you give me, and the service or amount you choose. A certificate for a service never shows the price. Not sure which service? Choose a dollar amount, and they can put it toward anything on my menu.</p>
</section>

<section id="buy">
  <h2 class="sec-head">Buy Online</h2>
  <p class="sec-sub">Pay here, and it comes straight to your inbox</p>
  <form class="gift-form" id="giftForm" novalidate>
    <div class="field"><label for="gService">Service or amount</label>
      <select id="gService" name="service" required>
        <option value="">Choose a service or an amount</option>
        <optgroup label="A dollar amount, toward any service">
          <option value="" data-amount="25">$25</option>
          <option value="" data-amount="50">$50</option>
          <option value="" data-amount="75">$75</option>
          <option value="" data-amount="100">$100</option>
          <option value="" data-amount="150">$150</option>
          <option value="" data-amount="200">$200</option>
          <option value="" data-amount="other">Another amount</option>
        </optgroup>
{gopts}
      </select></div>
    <div class="field hidden" id="gAmtField"><label for="gAmt">Amount</label>
      <input id="gAmt" name="amount" type="number" inputmode="numeric" min="20" max="1000" step="1" placeholder="Whole dollars, $20 to $1,000" aria-describedby="gAmtHint">
      <div class="field-hint" id="gAmtHint">Good toward any service. If a visit costs less, the rest stays on the certificate for next time.</div></div>
    <div class="field"><label for="gTo">Name on the certificate</label>
      <input id="gTo" name="to" maxlength="40" autocomplete="off" placeholder="Dad, Grandpa, or his name" required></div>
    <div class="two">
      <div class="field"><label for="gFn">Your first name</label><input id="gFn" name="firstName" maxlength="40" autocomplete="given-name" required></div>
      <div class="field"><label for="gLn">Your last name</label><input id="gLn" name="lastName" maxlength="40" autocomplete="family-name"></div>
    </div>
    <div class="field"><label for="gEm">Your email</label>
      <input id="gEm" name="email" type="email" inputmode="email" maxlength="120" autocomplete="email" aria-describedby="gEmHint" required>
      <div class="field-hint" id="gEmHint">The certificate comes here the moment you pay, ready to print or forward.</div></div>
    <div class="field"><label for="gPh">Your mobile <span class="opt">(optional)</span></label>
      <input id="gPh" name="phone" type="tel" maxlength="30" autocomplete="tel"></div>
    <div class="field"><label for="gMsg">Anything I should know? <span class="opt">(optional)</span></label>
      <textarea id="gMsg" name="message" rows="2" maxlength="300" placeholder="It&rsquo;s for his birthday on the 20th"></textarea></div>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <div class="gift-total" id="gTotal" aria-live="polite"></div>
    <button class="btn btn-gold" type="submit" id="gBtn">Continue to Payment</button>
    <div class="gift-err" id="gErr" role="alert"></div>
    <p class="gift-fine">Secure checkout by Square: Apple&nbsp;Pay, Google&nbsp;Pay or card. Valid two years from purchase. Rather pay in person? Call or text me and pick it up at the shop.</p>
  </form>
  <div class="gift-done hidden" id="giftDone" aria-live="polite"></div>
{gift_js}
</section>

<section class="guide" id="guide">
  <h2 class="sec-head">How It Works</h2>
  <p class="sec-sub">Four simple steps</p>
  <div class="guide-grid steps">
{gsteps}
  </div>
</section>

<section id="film">
  <h2 class="sec-head">The Gift He&rsquo;ll Actually Use</h2>
  <p class="sec-sub">A short film from the suite</p>
  <a class="yt" href="https://www.youtube.com/watch?v={YT_ID}" target="_blank" rel="noopener" data-yt="{YT_ID}" aria-label="Play the film: The Gift He&rsquo;ll Actually Use">
    <img src="/gift-video-poster.webp" alt="Sandy giving a hot towel straight-razor shave, the opening of the Scissors by Sandy gift certificate film" width="1280" height="720" loading="lazy" decoding="async">
    <span class="yt-play" aria-hidden="true"></span>
  </a>
  <script>
  // The film loads from YouTube only when someone presses play, so the page stays light.
  (function () {{
    var a = document.querySelector('a.yt'); if (!a) return;
    a.addEventListener('click', function (e) {{
      e.preventDefault();
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + a.getAttribute('data-yt') + '?autoplay=1&rel=0&playsinline=1';
      f.title = 'The Gift He\u2019ll Actually Use';
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      a.innerHTML = ''; a.appendChild(f); a.removeAttribute('href'); a.removeAttribute('target');
      if (window.gtag) gtag('event', 'gift_film_play');
    }}, {{ once: true }});
  }})();
  </script>
</section>

<section id="ideas">
  <h2 class="sec-head">What to Give</h2>
  <p class="sec-sub">A few places to start</p>
  <div class="guide-grid">
{gideas}
  </div>
</section>

<section id="words">
  <h2 class="sec-head">What Clients Say</h2>
  <p class="sec-sub">Rated 5.0 stars on Google</p>
  <div class="quote-grid one">
{gquotes}
  </div>
  <p class="quote-note">Read every review on <a href="https://search.google.com/local/reviews?placeid=ChIJv508gQTPw4kRJdMmGQk01zw" target="_blank" rel="noopener">Google</a></p>
</section>

<section id="faq">
  <h2 class="sec-head">Common Questions</h2>
  <div class="faq-wrap">
{gfaq}
  </div>
</section>

<section id="visit" class="visit-strip">
  <h2 class="sec-head">Visit the Shop</h2>
  <p class="sec-sub">By appointment only</p>
  <div class="visit-grid">
    <div>
      <h3 class="visit-h">Location</h3>
      <p>The Shoppes at Old Bridge<br>3813 US 9 North, Suite 101<br>Old Bridge, NJ 08857</p>
      <p style="margin-top:.6rem"><a href="https://www.google.com/maps/search/?api=1&amp;query=Scissors+by+Sandy+Old+Bridge+NJ&amp;query_place_id=ChIJv508gQTPw4kRJdMmGQk01zw" target="_blank" rel="noopener" style="color:var(--gold-text);letter-spacing:.12em;text-transform:uppercase;font-size:.8rem">Get Directions &rarr;</a></p>
    </div>
    <div>
      <h3 class="visit-h">Hours</h3>
      <p>{hours}</p>
    </div>
    <div>
      <h3 class="visit-h">Gift Certificates</h3>
      <p><a class="btn btn-gold" data-gift="text" href="{SMS_GIFT}" style="font-size:.72rem;padding:.75rem 1.8rem">Text Sandy</a></p>
      <p style="margin-top:.9rem">{TEL}</p>
      <p style="margin-top:.3rem;font-size:.85rem">Call or text, and I&rsquo;ll take it from there</p>
    </div>
  </div>
</section>

<section id="more">
  <h2 class="sec-head">Also in the Chair</h2>
  <p class="sec-sub">More from the suite</p>
  <div class="more-grid">
{gmore}
  </div>
</section>
</main>

{footer}
</body>
</html>
"""
    d = os.path.join(SITE, g['slug']); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(gpage)
    out.append(f"site/{g['slug']}/index.html")

    # ------------------------------------------------------------ 404 page
    # Netlify serves /404.html for any address that does not exist. Every link in
    # it starts with "/" because it can be shown at any depth. Never indexed.
    nav404 = nav_items()
    page404 = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<!-- GENERATED by pricing/build_pages.py. Do not edit by hand. -->
<title>Page Not Found | Scissors by Sandy</title>
  <meta name="robots" content="noindex">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
  <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <meta name="theme-color" content="#16293C">
  <link rel="preconnect" href="https://www.googletagmanager.com">
{fonts}
<style>{css}{EXTRA_CSS}</style>
{ga}
</head>
<body class="sub">

<div class="topstack">
  {promo}
<nav aria-label="Main">
  <a class="nav-brand gold-grad" href="/">SCISSORS BY SANDY</a>
  <ul>
{nav404}
  </ul>
</nav>
</div>

<main id="main">
<header class="page-hero" id="top">
  <picture><source srcset="/sbs-emblem.webp" type="image/webp"><img class="mark" src="/sbs-emblem.png" alt="Scissors by Sandy emblem" width="230" height="230" decoding="async"></picture>
  <h1 class="gold-grad">That Page Isn&rsquo;t Here</h1>
  <p class="page-intro">The link is out of date, or the address has a typo. Everything you need is one tap away.</p>
  <div class="cta-row">
    <a class="btn btn-gold" href="/">Go to the Homepage</a>
    <a class="btn btn-line" href="/#services">Services &amp; Pricing</a>
  </div>
  <p class="book-help">Looking to book? Call or text me at {TEL}</p>
</header>
</main>

{footer}
</body>
</html>
"""
    open(os.path.join(SITE, '404.html'), 'w', encoding='utf-8').write(page404)
    out.append("site/404.html")

    # ------------------------------------------------------------ llms.txt
    # A plain-text summary for AI assistants (ChatGPT, Claude, Perplexity and the
    # like), following the llms.txt convention. Built from prices.json and the
    # homepage hours, so an assistant never quotes a price the site doesn't.
    L = ["# Scissors by Sandy", "",
         "> A private one-chair barber shop in Old Bridge, New Jersey, woman-owned and run by female master barber "
         "Sandra (Sandy) Mordan. English and Spanish spoken (se habla español). Men's and kids' haircuts, hot towel straight-razor shaves, beard shaping, "
         "facials, scalp treatments, waxing and wedding packages. By appointment only.", "",
         "## Key facts", "",
         "- Address: The Shoppes at Old Bridge, 3813 US 9 North, Suite 101, Old Bridge, NJ 08857",
         "- Phone or text: (848) 230-5995",
         f"- Book online: {booking.absolute(D)}",
         "- Website: https://scissorsbysandy.com/",
         "- Walk-ins: no, by appointment only",
         "- Change or cancel: online on the booking page (Find it to move or cancel), or call or text (848) 230-5995",
         "- Paying: at the visit, or optionally ahead online; a card can also be saved for checkout. No deposits or cancellation fees on regular appointments (only The Wedding Party package is held with a deposit)",
         "- Languages: English and Spanish",
         "- Woman-owned: yes",
         "- Parking: free, directly outside the suite",
         "- First responders: $5 off their total, every visit",
         "- Gift certificates: made out for any service or for a dollar amount toward any service ($20 to $1,000), bought online at /gift-certificates/ (emailed instantly) or by call or text, valid two years from purchase",
         "- Areas served: Old Bridge, Matawan, Marlboro, Manalapan, Monroe Township, East Brunswick, Sayreville, Aberdeen and Parlin",
         "", "## Hours", ""]
    L += [f"- {text(x)}" for x in hours.split('<br>') if text(x)]
    L += ["", "## Services and prices", ""]
    for c in D['categories']:
        L += [f"### {text(c['name'])}", ""]
        L += [f"- {text(s['name'])}: ${s['price']}, {s['minutes']} minutes. {text(s['desc'])}" for s in c['services']]
        L += [""]
    L += ["## Pages", "", f"- [Home]({BASE}/): services, prices, hours, reviews and booking"]
    L += [f"- [{LABEL[q['slug']]}]({BASE}/{q['slug']}/): {q['desc']}" for q in PAGES + [GIFT]]
    open(os.path.join(SITE, 'llms.txt'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')
    out.append("site/llms.txt")
    # ------------------------------------------------------------ photos in sitemap.xml
    # Lists each service page's real shop photos (largest file) under that page, so they can
    # appear in Google Images. Regenerated every build so it can never drift from the pages.
    sp = os.path.join(SITE, 'sitemap.xml'); sm = open(sp, encoding='utf-8').read()
    sm = re.sub(r'\s*<image:image>.*?</image:image>', '', sm, flags=re.S)
    if 'xmlns:image=' not in sm:
        sm = sm.replace('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
                        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
                        'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">', 1)
    for q in PAGES:
        photos = list((q.get('pics') or {}).values()) + [x for x in (q.get('guide_pics') or []) if x]
        if q.get('guide_fig'): photos.append(q['guide_fig'][:3])
        if not photos: continue
        loc = f"<loc>{BASE}/{q['slug']}/</loc>"
        if loc not in sm: raise SystemExit(f"build_pages: {loc} missing from sitemap.xml")
        tags = ''.join(f"\n    <image:image>\n      <image:loc>{BASE}/photos/{b}-{big}.webp</image:loc>\n    </image:image>"
                       for b, big, _alt in photos)
        sm = re.sub(r'(' + re.escape(loc) + r'.*?<priority>[^<]*</priority>)', lambda m: m.group(1) + tags, sm, count=1, flags=re.S)
    # homepage photos (hand-placed in site/index.html): listed under / the same way
    hp = re.findall(r'srcset="/photos/[^" ]+-480\.webp 480w, /photos/([^" ]+)-(\d+)\.webp \d+w"', home)
    if hp:
        loc = f"<loc>{BASE}/</loc>"
        tags = ''.join(f"\n    <image:image>\n      <image:loc>{BASE}/photos/{b}-{big}.webp</image:loc>\n    </image:image>"
                       for b, big in dict.fromkeys(hp))
        sm = re.sub(r'(' + re.escape(loc) + r'.*?<priority>[^<]*</priority>)', lambda m: m.group(1) + tags, sm, count=1, flags=re.S)
    open(sp, 'w', encoding='utf-8').write(sm)
    out.append("site/sitemap.xml")
    return out

if __name__ == '__main__':
    for f in build(): print('wrote', f)
