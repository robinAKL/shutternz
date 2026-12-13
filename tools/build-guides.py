# Builds the guide pages (SEO content) from the text below.
#   python tools/build-guides.py
# Each page gets the same header, footer, canonical URL, share tags and
# structured data (breadcrumbs, plus FAQ answers where a page has them).
# Prices and rules quoted here come from rules.js; update both together.
import json, html, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = 'https://shutternz.com'
FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />'
         '<link href="https://fonts.googleapis.com/css2?family=Marcellus&family=Jost:wght@400;500;600&display=swap" rel="stylesheet" />')

def faq_html(items):
    return '<div class="g-faq">' + ''.join(
        f'<details><summary>{html.escape(q)}</summary><div>{a}</div></details>' for q, a in items) + '</div>'

def strip_tags(s):
    import re
    return re.sub(r'<[^>]+>', '', s).strip()

def page(slug, lang, title, desc, h1, crumbs, body, faq=None, extra_ld=None, alt=None, nav=None, foot=None):
    url = f'{SITE}/{slug}'
    ld = [{'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': SITE + u} for i, (n, u) in enumerate(crumbs)]}]
    ld.append({'@context': 'https://schema.org', '@type': 'WebPage', '@id': url, 'url': url, 'name': title, 'description': desc,
               'inLanguage': lang, 'isPartOf': {'@id': f'{SITE}/#website'}, 'about': {'@id': f'{SITE}/#product'},
               'publisher': {'@id': f'{SITE}/#business'}, 'dateModified': '2026-12-11'})
    if faq:
        ld.append({'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
            {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': strip_tags(a)}} for q, a in faq]})
    ld += extra_ld or []
    alts = ''.join(f'<link rel="alternate" hreflang="{h}" href="{u}" />' for h, u in (alt or []))
    nav = nav or ('<a href="/plantation-shutters-auckland">Auckland</a><a href="/plantation-shutters-cost-nz">Prices</a>'
                  '<a href="/how-to-measure-for-shutters">Measuring</a><a href="/shutters-faq">FAQ</a>'
                  '<a class="g-btn" href="/design.html">Design your shutters</a>')
    foot = foot or ('<span>© 2026 Shutter NZ · 24B Parkway Drive, Rosedale, Auckland 0632 · Delivery in Auckland or free pick-up · <a href="mailto:hello@shutternz.com">hello@shutternz.com</a></span><nav>'
                    '<a href="/">Home</a><a href="/plantation-shutters-auckland">Plantation shutters Auckland</a>'
                    '<a href="/plantation-shutters-cost-nz">Shutter prices NZ</a><a href="/how-to-measure-for-shutters">How to measure</a>'
                    '<a href="/shutters-faq">FAQ</a><a href="/install.html">Installation guide</a><a href="/zh" lang="zh-Hans">中文</a></nav>')
    crumb_html = ' › '.join(f'<a href="{u}">{html.escape(n)}</a>' if i < len(crumbs) - 1 else html.escape(n) for i, (n, u) in enumerate(crumbs))
    og_locale = 'zh_CN' if lang.startswith('zh') else 'en_NZ'
    doc = f'''<!doctype html>
<html lang="{lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{html.escape(title)}</title>
  <meta name="description" content="{html.escape(desc)}" />
  <link rel="canonical" href="{url}" />
  {alts}
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Shutter NZ" />
  <meta property="og:locale" content="{og_locale}" />
  <meta property="og:url" content="{url}" />
  <meta property="og:title" content="{html.escape(title)}" />
  <meta property="og:description" content="{html.escape(desc)}" />
  <meta name="twitter:card" content="summary" />
  {FONTS}
  <link rel="stylesheet" href="/guide.css" />
  <script type="application/ld+json">
{json.dumps(ld, ensure_ascii=False, indent=1)}
  </script>
</head>
<body>
  <header class="g-top"><a class="g-brand" href="/">Shutter<em>NZ</em></a><nav class="g-nav">{nav}</nav></header>
  <main class="g-main">
    <p class="g-crumbs">{crumb_html}</p>
    <h1>{h1}</h1>
{body}
{faq_html(faq) if faq else ''}
  </main>
  <footer class="g-foot">{foot}</footer>
</body>
</html>
'''
    (ROOT / f'{slug}.html').write_text(doc, encoding='utf-8', newline='\n')
    print('wrote', slug)

CTA = '<div class="g-cta"><a class="g-btn" href="/design.html">Measure and design in 3D</a><a class="g-btn g-btn--line" href="/plantation-shutters-cost-nz">See prices</a></div>'
RELATED = lambda *links: '<div class="g-related"><h3>Related</h3><ul>' + ''.join(f'<li><a href="{u}">{t}</a></li>' for t, u in links) + '</ul></div>'
SUBURBS = ['Auckland Central', 'Ponsonby', 'Grey Lynn', 'Mt Eden', 'Epsom', 'Remuera', 'Parnell', 'Newmarket', 'Mt Albert', 'Sandringham',
           'Mt Roskill', 'Onehunga', 'Ellerslie', 'Mission Bay', 'St Heliers', 'Glendowie', 'Takapuna', 'Devonport', 'Milford', 'Albany',
           'Glenfield', 'Browns Bay', 'Orewa', 'Whangaparāoa', 'Henderson', 'Te Atatū', 'Titirangi', 'New Lynn', 'Hobsonville', 'Massey',
           'Howick', 'Pakuranga', 'Botany', 'Flat Bush', 'Half Moon Bay', 'Manukau', 'Papatoetoe', 'Takanini', 'Papakura', 'Pukekohe']

RANGES_TABLE = '''<table class="g-table"><thead><tr><th>Range</th><th>Material</th><th>Best for</th><th>Warranty</th></tr></thead><tbody>
<tr><td><b>Eco</b></td><td>PVC</td><td>Kitchens, bathrooms and laundries. Moisture-proof, white.</td><td>5 years</td></tr>
<tr><td><b>Classic</b></td><td>Premium PVC</td><td>Any room, including wet areas. Our longest warranty.</td><td>20 years</td></tr>
<tr><td><b>Natural</b></td><td>Pinewood</td><td>Living rooms and bedrooms. Light, painted timber.</td><td>5 years</td></tr>
<tr><td><b>Prime</b></td><td>Basswood</td><td>Living areas where you want fine timber, painted or stained.</td><td>10 years</td></tr>
</tbody></table>'''

PRICE_TABLE = '''<table class="g-table"><thead><tr><th>Window (W × H, inside fit)</th><th>Charged area</th><th>Panels</th><th class="n">Price incl. GST</th></tr></thead><tbody>
<tr><td>900 × 1200 mm</td><td>1.08 m²</td><td>2</td><td class="n">$459.54</td></tr>
<tr><td>1200 × 1500 mm</td><td>1.80 m²</td><td>2</td><td class="n">$765.90</td></tr>
<tr><td>1800 × 2100 mm</td><td>3.77 m²</td><td>3</td><td class="n">$1,604.14</td></tr>
<tr><td>2400 × 2100 mm</td><td>5.03 m²</td><td>3</td><td class="n">$2,140.27</td></tr>
</tbody></table>'''

# ---------------------------------------------------------------- Auckland
auckland_faq = [
 ('How much do plantation shutters cost in Auckland?', '<p>Our made-to-measure plantation shutters are $370 per square metre plus GST, which is <b>$425.50 per m² including GST</b>, in every range. A typical 1200 × 1500 mm window costs $765.90 including GST. Delivery in Auckland is $10 per m² (at least $50) plus GST, or pick-up from Rosedale is free. Installation is optional and quoted separately.</p>'),
 ('Do you install shutters in Auckland?', '<p>Yes. You can fit them yourself with our step-by-step 3D installation guide, or tick “install them for me” at checkout and we send you a separate quote for installation anywhere in Auckland.</p>'),
 ('Do you deliver outside Auckland?', '<p>Not online yet. Delivery to the rest of New Zealand is coming soon. You can collect your order free from our Rosedale warehouse (24B Parkway Drive, Rosedale, Auckland), or choose your region at checkout and send us an enquiry.</p>'),
 ('Can I pick up my shutters?', '<p>Yes. Choose pick-up at checkout and collect your order free from 24B Parkway Drive, Rosedale, Auckland 0632. We email you when it is ready.</p>'),
 ('How long do made-to-measure shutters take?', '<p>Every shutter is made to order. After we check your measurements, making usually takes 10 to 12 weeks, then we deliver to your door. We email you at every step, and you can follow your order in your account.</p>'),
 ('Can I measure my own windows?', '<p>Yes. Our online designer shows each measurement on a 3D model of your window: three widths, three heights, two diagonals and the recess depth. We check every measurement before anything is made, and contact you if something needs confirming.</p>'),
 ('Which shutters are best for bathrooms in Auckland?', '<p>Choose PVC: our <b>Eco</b> or <b>Classic</b> ranges are moisture-proof and suit bathrooms, kitchens and laundries. Timber (pinewood or basswood) is best kept to dry rooms.</p>'),
]
page('plantation-shutters-auckland', 'en-NZ',
 'Plantation Shutters Auckland | Made to Measure from $425.50/m² | Shutter NZ',
 'Made-to-measure plantation shutters in Auckland from $425.50 per m² incl. GST. Measure with our 3D guide, design online, delivered across Auckland with optional installation.',
 'Plantation shutters <em>in Auckland</em>',
 [('Home', '/'), ('Plantation shutters Auckland', '/plantation-shutters-auckland')],
 f'''    <p class="g-lede">Made-to-measure plantation shutters for Auckland homes, designed by you online in 3D and made to your exact window size.</p>
    <div class="g-answer"><p><b>In short:</b> Shutter NZ makes custom plantation shutters for Auckland at one clear price of <b>$425.50 per m² including GST</b>. You measure with our step-by-step 3D guide, choose from four ranges (PVC, premium PVC, pinewood and basswood), and pay online. We check every measurement, make your shutters in about 10 to 12 weeks, and deliver anywhere in Auckland for $10 per m² (minimum $50) plus GST, or you can collect them free from our warehouse at 24B Parkway Drive, Rosedale. Fit them yourself with our 3D guide, or ask us for an installation quote.</p></div>
    {CTA}
    <h2>Why Auckland homeowners choose plantation shutters</h2>
    <p>Plantation shutters are hinged panels of adjustable louvres fitted inside or over your window frame. Tilt the louvres to control light and privacy, or swing the panels open for a clear view. They suit Auckland villas, bungalows and new builds alike, and are easy to wipe clean.</p>
    <ul><li><b>Light and privacy in one:</b> angle the louvres to let light in while keeping street views out.</li>
    <li><b>Built for Auckland’s humidity:</b> our PVC ranges are moisture-proof for bathrooms, kitchens and coastal homes.</li>
    <li><b>Made to measure:</b> every panel is made to your window, from 300 mm up to 3.6 m wide and 2.6 m high.</li></ul>
    <h2>Our four ranges</h2>
    <p>Every range is the same price per square metre. Choose by room and finish.</p>
    {RANGES_TABLE}
    <h2>Prices for common Auckland windows</h2>
    <p>Your price is the area of the finished shutter times $425.50 per m² including GST, plus any extras you choose (such as stainless steel or hidden hinges). Each window is charged at a minimum of 0.5 m², and each order at a minimum of 1 m².</p>
    {PRICE_TABLE}
    <p class="g-fine">Shutter only, Classic range with standard options, inside fit. Delivery in Auckland is added at checkout. <a href="/plantation-shutters-cost-nz">See the full price guide.</a></p>
    <h2>How it works</h2>
    <ol class="g-steps">
      <li><b>Measure.</b> Our <a href="/how-to-measure-for-shutters">3D measuring guide</a> lights up each line to measure, one at a time.</li>
      <li><b>Design.</b> Choose inside or outside fit, range, colour, louvre size and panel layout, and see it on your window in 3D.</li>
      <li><b>Order and pay online.</b> One clear price, paid securely by card.</li>
      <li><b>We check.</b> We review every measurement and contact you if something needs confirming. If we cannot make it, you get a full refund.</li>
      <li><b>Made and delivered.</b> Made to order in about 10 to 12 weeks and delivered to your door in Auckland.</li>
      <li><b>Install.</b> Follow our <a href="/install.html">step-by-step 3D installation guide</a>, or book our installers (quoted separately).</li>
    </ol>
    <h2>Areas we deliver to</h2>
    <p>We deliver across the Auckland region, including:</p>
    <ul class="g-cols">{''.join(f'<li>{s}</li>' for s in SUBURBS)}</ul>
    <h2>Free pick-up in Rosedale</h2>
    <p>Prefer to collect? Choose pick-up at checkout and collect your order free from our warehouse at <b>24B Parkway Drive, Rosedale, Auckland 0632</b> on the North Shore. We email you when it is ready. Pick-up is open to customers from anywhere in New Zealand.</p>
    <p>Outside Auckland and need delivery? Delivery to the rest of New Zealand is coming soon. Send us an enquiry from the checkout and we will be in touch.</p>
    <h2>Questions</h2>''',
 faq=auckland_faq,
 alt=[('en-NZ', f'{SITE}/plantation-shutters-auckland'), ('zh-Hans', f'{SITE}/zh'), ('x-default', f'{SITE}/plantation-shutters-auckland')],
 extra_ld=[{'@context': 'https://schema.org', '@type': 'Service', 'name': 'Plantation shutters, made to measure', 'serviceType': 'Plantation shutters',
   'provider': {'@id': f'{SITE}/#business'}, 'areaServed': {'@type': 'City', 'name': 'Auckland'},
   'offers': {'@type': 'Offer', 'priceCurrency': 'NZD', 'price': '425.50', 'priceSpecification': {'@type': 'UnitPriceSpecification', 'price': '425.50',
     'priceCurrency': 'NZD', 'unitCode': 'MTK', 'valueAddedTaxIncluded': True}}}])

# ---------------------------------------------------------------- price guide
cost_faq = [
 ('How much are plantation shutters per square metre in NZ?', '<p>Ours are <b>$370 per m² plus GST ($425.50 incl. GST)</b> for every range: Eco and Classic PVC, Natural pinewood and Prime basswood. The area is the finished shutter, width times height.</p>'),
 ('Are DIY plantation shutters cheaper?', '<p>Measuring and fitting them yourself saves the cost of a measure-and-quote visit and installation. Our price covers the shutters made to measure; installation in Auckland is optional and quoted separately.</p>'),
 ('What extras cost more?', '<p>Per m² plus GST: stained finish +$20, stainless steel hinges +$10, hidden hinges +$40, fully concealed tilt rod +$40. Standard colour-matched hinges and centre, side or rear tilt rods are included.</p>'),
 ('Is there a minimum order?', '<p>Each window is charged at a minimum of 0.5 m², and each order at a minimum of 1 m².</p>'),
 ('How much is delivery?', '<p>In Auckland, delivery is $10 per m² of shutters with a $50 minimum, plus GST. Pick-up from our Rosedale warehouse is free. Delivery to the rest of New Zealand is coming soon.</p>'),
]
page('plantation-shutters-cost-nz', 'en-NZ',
 'Plantation Shutter Prices NZ (2026) | Cost per m² and Examples | Shutter NZ',
 'What plantation shutters cost in New Zealand: $425.50 per m² incl. GST at Shutter NZ, with worked prices for common window sizes, extras, delivery and installation.',
 'Plantation shutter prices <em>in New Zealand</em>',
 [('Home', '/'), ('Shutter prices NZ', '/plantation-shutters-cost-nz')],
 f'''    <p class="g-lede">A clear guide to what made-to-measure plantation shutters cost, with real prices for common window sizes.</p>
    <div class="g-answer"><p><b>In short:</b> at Shutter NZ, plantation shutters cost <b>$370 per m² plus GST, or $425.50 per m² including GST</b>, whichever range you choose. A 1200 × 1500 mm window comes to about $766 including GST. Delivery in Auckland is $10 per m² (minimum $50) plus GST, and installation is optional and quoted separately.</p></div>
    {CTA}
    <h2>How the price is worked out</h2>
    <ol><li>Take the finished size of the shutter: width × height in metres. For an inside fit this is your window opening less a few millimetres of clearance.</li>
    <li>Multiply by $425.50 (including GST).</li>
    <li>Add any extras per m², such as stainless steel or hidden hinges.</li>
    <li>Add delivery. In Auckland that is $10 per m², at least $50, plus GST. Pick-up from Rosedale is free.</li></ol>
    <p>Our online designer does this for you as you measure, and shows the exact price before you order.</p>
    <h2>Example prices</h2>
    {PRICE_TABLE}
    <p class="g-fine">Shutter only, standard options, inside fit, including GST. Each window is charged at a minimum of 0.5 m² and each order at a minimum of 1 m².</p>
    <h2>Extras</h2>
    <table class="g-table"><thead><tr><th>Option</th><th class="n">Per m² + GST</th></tr></thead><tbody>
    <tr><td>Stained timber finish (Prime range)</td><td class="n">+$20</td></tr>
    <tr><td>Stainless steel hinges (bathrooms, coastal homes)</td><td class="n">+$10</td></tr>
    <tr><td>Hidden hinges</td><td class="n">+$40</td></tr>
    <tr><td>Fully concealed tilt rod</td><td class="n">+$40</td></tr>
    <tr><td>Standard hinges; centre, side or rear tilt rod; any louvre size (63, 76, 89 or 114 mm)</td><td class="n">Included</td></tr>
    </tbody></table>
    <h2>Which range is right for you?</h2>
    {RANGES_TABLE}
    <h2>Installation</h2>
    <p>If you can use a drill and a spirit level, you can fit hinged shutters yourself. Our <a href="/install.html">3D installation guide</a> shows every step for inside, outside and frame-mounted fits. If you would rather not, we install across Auckland and quote each order separately.</p>
    <h2>Questions</h2>''',
 faq=cost_faq)

# ---------------------------------------------------------------- measuring
measure_steps = [
 ('Choose inside or outside fit', 'An <b>inside fit</b> sits within the window recess and needs enough depth for the louvres to turn. An <b>outside fit</b> covers the recess and overlaps the wall around it, usually by about 50 mm each side.'),
 ('Measure the width in three places', 'Measure across the top, middle and bottom of the opening, in millimetres, from one side of the recess to the other.'),
 ('Measure the height in three places', 'Measure down the left, centre and right, from the top of the recess to the sill.'),
 ('Measure both diagonals (a check)', 'Corner to corner, both ways. This only checks the window: if they differ by more than about 15 mm the opening is out of square, and a frame with a lip can hide the gap. Diagonals are not part of the shutter size.'),
 ('Measure the recess depth (a check)', 'From the front of the window frame to the glass or the nearest handle. This only checks the louvres have room to tilt inside the recess; it is not part of the shutter size.'),
 ('Note handles and obstacles', 'Window handles, locks and alarm sensors can catch the louvres. Measure how far they stick out.'),
]
page('how-to-measure-for-shutters', 'en-NZ',
 'How to Measure for Plantation Shutters (Step by Step, NZ) | Shutter NZ',
 'How to measure your windows for made-to-measure plantation shutters: inside vs outside fit, three widths, three heights, diagonals and recess depth. With a free 3D guide.',
 'How to measure for <em>plantation shutters</em>',
 [('Home', '/'), ('How to measure', '/how-to-measure-for-shutters')],
 f'''    <p class="g-lede">Measuring for shutters takes about ten minutes per window with a steel tape measure. Here is exactly what to measure.</p>
    <div class="g-answer"><p><b>In short:</b> measure the window opening in millimetres: <b>three widths</b> (top, middle, bottom), <b>three heights</b> (left, centre, right), <b>both diagonals</b> and the <b>recess depth</b>. Your shutters are made from the width and height; the diagonals and depth only check the window is square and deep enough. Use a steel tape, not a cloth one. Do not make any deductions yourself: we work out the finished size from your measurements and check every one before anything is made.</p></div>
    <div class="g-cta"><a class="g-btn" href="/design.html">Open the 3D measuring guide</a></div>
    <h2>What you need</h2>
    <ul><li>A steel tape measure in millimetres</li><li>A pen and paper, or your phone</li><li>A step ladder for tall windows</li></ul>
    <h2>Step by step</h2>
    <ol class="g-steps">{''.join(f'<li><b>{t}.</b> {d}</li>' for t, d in measure_steps)}</ol>
    <h2>Tips for accurate measurements</h2>
    <ul><li>Measure every window, even if they look the same.</li>
    <li>Write measurements in millimetres, not centimetres.</li>
    <li>Use the <b>smallest</b> width and height for an inside fit. Our designer does this for you.</li>
    <li>Windows taller than 1500 mm get a midrail (a horizontal divider) for strength.</li>
    <li>We make shutters from 300 mm up to 3.6 m wide and 2.6 m high.</li></ul>
    <h2>Measure with our 3D guide</h2>
    <p>Our <a href="/design.html">online designer</a> shows your window in 3D and highlights each line to measure, one at a time. It checks your numbers as you go, works out the finished size and shows your price straight away.</p>
    <h2>Questions</h2>''',
 faq=[
  ('Should I measure in millimetres or centimetres?', '<p>Millimetres. Shutters are made to the millimetre, and a centimetre slip makes a big difference.</p>'),
  ('Do I take anything off my measurements?', '<p>No. Give us the exact opening. We take off the clearance an inside-fit shutter needs, and check every measurement before making.</p>'),
  ('What if my window is not square?', '<p>Measure both diagonals. If they differ noticeably, choose a frame with a lip (Z frame) or an outside fit to cover the gap. We will contact you if your measurements need a second look.</p>'),
  ('How deep does the recess need to be for an inside fit?', '<p>It depends on the louvre size: larger louvres need more depth to tilt. Our designer tells you if your recess is deep enough for the louvre you choose, and suggests a different fit if not.</p>'),
 ],
 extra_ld=[{'@context': 'https://schema.org', '@type': 'HowTo', 'name': 'How to measure for plantation shutters', 'totalTime': 'PT10M',
   'tool': [{'@type': 'HowToTool', 'name': 'Steel tape measure'}],
   'step': [{'@type': 'HowToStep', 'position': i + 1, 'name': t, 'text': strip_tags(d)} for i, (t, d) in enumerate(measure_steps)]}])

# ---------------------------------------------------------------- FAQ
faq_all = auckland_faq[:4] + [
 ('What are plantation shutters?', '<p>Interior window shutters made of hinged panels with wide, adjustable louvres. You tilt the louvres for light and privacy, and open the panels like doors.</p>'),
 ('PVC or timber shutters: which is better?', '<p>PVC (our Eco and Classic ranges) is moisture-proof and ideal for bathrooms, kitchens and coastal homes. Timber (Natural pinewood and Prime basswood) is lighter with a natural grain and suits living rooms and bedrooms.</p>'),
 ('Are plantation shutters better than blinds?', '<p>Shutters are fixed to the window, last for years and wipe clean, and the louvres give finer control of light and privacy. Blinds usually cost less up front. Many Auckland homes use shutters in living areas and bedrooms where they are seen and used every day.</p>'),
 ('Can I install plantation shutters myself?', '<p>Yes. If you can use a drill and a spirit level, you can fit hinged shutters. Our <a href="/install.html">3D installation guide</a> walks through every step: assemble the frame, place and level it, fix it, hang the panels, adjust the gaps and finish.</p>'),
 ('What sizes can you make?', '<p>From 300 mm to 3.6 m wide and 300 mm to 2.6 m high. Panels are 200 to 900 mm wide each (folding panels under 600 mm), so wide windows get more panels, and windows over 1500 mm tall get a midrail.</p>'),
 ('What louvre sizes are available?', '<p>63, 76, 89 and 114 mm. Larger louvres give a wider view; smaller ones suit smaller windows and shallow recesses.</p>'),
 ('What warranty do your shutters have?', '<p>Eco 5 years, Classic 20 years, Natural 5 years and Prime 10 years.</p>'),
 ('How do I pay?', '<p>Online by card through Stripe when you order. We check your measurements before making, and refund you in full if we cannot make your order.</p>'),
 ('Can I see my order’s progress?', '<p>Yes. Sign in with your email to see each order’s stage: received, checking measurements, being made, on its way and delivered. We also email you at every step.</p>'),
]
page('shutters-faq', 'en-NZ',
 'Plantation Shutters FAQ | Prices, Sizes, Installation, Auckland | Shutter NZ',
 'Answers about plantation shutters in Auckland and NZ: price per m², PVC vs timber, sizes, louvres, DIY installation, delivery, lead time and warranty.',
 'Plantation shutters: <em>your questions</em>',
 [('Home', '/'), ('FAQ', '/shutters-faq')],
 '''    <p class="g-lede">Straight answers about our made-to-measure plantation shutters.</p>
    <div class="g-cta"><a class="g-btn" href="/design.html">Design your shutters</a><a class="g-btn g-btn--line" href="/plantation-shutters-auckland">Shutters in Auckland</a></div>''',
 faq=faq_all)

# ---------------------------------------------------------------- 中文
zh_faq = [
 ('奥克兰百叶窗多少钱一平米？', '<p>我们的定制百叶窗（Plantation Shutters）统一价格：<b>每平方米 $370 + GST，含 GST 为 $425.50</b>，四个系列同价。常见的 1200 × 1500 mm 窗户约 $765.90（含 GST）。奥克兰送货每平方米 $10，最低 $50（+GST）。安装可选，单独报价。</p>'),
 ('可以自己量尺寸吗？', '<p>可以。网站的 3D 测量向导会在窗户模型上一条一条标出要量的位置：三个宽度、三个高度、两条对角线和窗洞深度。下单后我们会逐一核对尺寸，有问题会联系您。</p>'),
 ('提供安装吗？', '<p>提供。您可以跟着我们的 3D 安装指南自己装，也可以在结账时勾选“需要安装”，我们会为奥克兰地区单独报价。</p>'),
 ('多久能做好？', '<p>每一樘都是按尺寸定做。核对尺寸后一般 10–12 周做好，然后送货上门。每一步都会邮件通知，也可以登录账户查看订单进度。</p>'),
 ('卫生间、厨房适合哪种？', '<p>选 PVC：<b>Eco</b> 和 <b>Classic</b> 系列防潮，适合卫生间、厨房和洗衣房。木质（松木、椴木）适合客厅和卧室等干燥房间。</p>'),
 ('奥克兰以外能送吗？', '<p>目前在线只送奥克兰，新西兰其他地区即将开通。您可以选择到 Rosedale 仓库免费自提，或在结账时选择所在地区并留言，我们会联系您。</p>'),
 ('可以自提吗？', '<p>可以。结账时选“Pick up”，到 24B Parkway Drive, Rosedale, Auckland 0632 免费取货，做好后邮件通知您。</p>'),
]
page('zh', 'zh-Hans',
 '奥克兰百叶窗定制 | 新西兰实木/PVC 百叶窗 每平米$425.50含税 | Shutter NZ',
 '奥克兰定制百叶窗（Plantation Shutters），在线 3D 量尺寸、设计、下单，每平米 $425.50 含 GST。PVC 防潮、松木、椴木四个系列，奥克兰送货上门，可提供安装。',
 '奥克兰<em>百叶窗定制</em>',
 [('首页', '/'), ('奥克兰百叶窗', '/zh')],
 f'''    <p class="g-lede">新西兰奥克兰的定制百叶窗（Plantation Shutters）。在线跟着 3D 向导量尺寸、自己设计，按窗户实际尺寸定做。</p>
    <div class="g-answer"><p><b>简单说：</b>Shutter NZ 为奥克兰家庭定做百叶窗，统一价 <b>每平方米 $425.50（含 GST）</b>。您用 3D 向导自己量尺寸，从 PVC、高级 PVC、松木、椴木四个系列中选择，在线付款。我们核对每个尺寸，约 10–12 周做好，送货到奥克兰任何地方（每平米 $10，最低 $50，+GST），也可以到 Rosedale 仓库免费自提。可以跟着 3D 安装指南自己装，也可以请我们安装（单独报价）。</p></div>
    <div class="g-cta"><a class="g-btn" href="/design.html">开始 3D 量尺寸和设计</a><a class="g-btn g-btn--line" href="/plantation-shutters-auckland" lang="en">English</a></div>
    <p class="g-fine">设计和下单页面目前为英文，按提示一步步操作即可。</p>
    <h2>四个系列</h2>
    <table class="g-table"><thead><tr><th>系列</th><th>材质</th><th>适合</th><th>质保</th></tr></thead><tbody>
    <tr><td><b>Eco</b></td><td>PVC</td><td>厨房、卫生间、洗衣房，防潮，白色</td><td>5 年</td></tr>
    <tr><td><b>Classic</b></td><td>高级 PVC</td><td>所有房间，包括潮湿区域，质保最长</td><td>20 年</td></tr>
    <tr><td><b>Natural</b></td><td>松木</td><td>客厅、卧室，轻巧，喷漆</td><td>5 年</td></tr>
    <tr><td><b>Prime</b></td><td>椴木</td><td>客厅等，细腻木纹，可喷漆或木色</td><td>10 年</td></tr>
    </tbody></table>
    <h2>常见窗户价格</h2>
    <table class="g-table"><thead><tr><th>窗户（宽 × 高，内嵌安装）</th><th>计价面积</th><th>扇数</th><th class="n">含 GST</th></tr></thead><tbody>
    <tr><td>900 × 1200 mm</td><td>1.08 m²</td><td>2</td><td class="n">$459.54</td></tr>
    <tr><td>1200 × 1500 mm</td><td>1.80 m²</td><td>2</td><td class="n">$765.90</td></tr>
    <tr><td>1800 × 2100 mm</td><td>3.77 m²</td><td>3</td><td class="n">$1,604.14</td></tr>
    <tr><td>2400 × 2100 mm</td><td>5.03 m²</td><td>3</td><td class="n">$2,140.27</td></tr>
    </tbody></table>
    <p class="g-fine">仅百叶窗本身，标准配置。每樘最少按 0.5 m² 计，每单最少 1 m²。送货费结账时计算。</p>
    <h2>流程</h2>
    <ol class="g-steps">
      <li><b>量尺寸：</b>3D 向导标出每条要量的线，约 10 分钟一樘。</li>
      <li><b>设计：</b>选内嵌或外挂安装、系列、颜色、叶片尺寸（63/76/89/114 mm）和开扇方式，3D 实时预览。</li>
      <li><b>在线付款：</b>价格透明，银行卡安全支付（Stripe）。</li>
      <li><b>核对：</b>我们逐一核对尺寸，有问题联系您；做不了全额退款。</li>
      <li><b>生产和送货：</b>约 10–12 周，送货到奥克兰家门口，或到 Rosedale 仓库免费自提。</li>
      <li><b>安装：</b>跟着 <a href="/install.html">3D 安装指南</a>自己装，或请我们安装（单独报价）。</li>
    </ol>
    <h2>送货范围</h2>
    <p>奥克兰全区，包括 Auckland Central、North Shore（Takapuna、Albany、Glenfield）、East Auckland（Howick、Botany、Flat Bush、Pakuranga）、West Auckland（Henderson、New Lynn、Hobsonville）、South Auckland（Manukau、Papatoetoe、Takanini、Papakura）以及 Epsom、Remuera、Mt Eden、Mt Albert、Mt Roskill 等。新西兰其他地区即将开通。</p>
    <h2>免费自提</h2>
    <p>结账时选择自提，到我们的仓库免费取货：<b>24B Parkway Drive, Rosedale, Auckland 0632</b>（North Shore）。做好后邮件通知您。新西兰任何地区的客户都可以选择自提。</p>
    <h2>常见问题</h2>''',
 faq=zh_faq,
 alt=[('en-NZ', f'{SITE}/plantation-shutters-auckland'), ('zh-Hans', f'{SITE}/zh'), ('x-default', f'{SITE}/plantation-shutters-auckland')],
 nav='<a href="/plantation-shutters-auckland" lang="en">English</a><a class="g-btn" href="/design.html">开始设计</a>',
 foot='<span>© 2026 Shutter NZ · 奥克兰百叶窗定制 · 24B Parkway Drive, Rosedale, Auckland 0632 · <a href="mailto:hello@shutternz.com">hello@shutternz.com</a></span><nav><a href="/">首页</a><a href="/plantation-shutters-auckland" lang="en">Plantation shutters Auckland</a><a href="/plantation-shutters-cost-nz" lang="en">Prices</a><a href="/install.html">安装指南</a></nav>')
