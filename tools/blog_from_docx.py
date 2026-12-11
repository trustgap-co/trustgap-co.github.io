#!/usr/bin/env python3
"""Turns a Word document of blog posts into TrustGap blog pages.

    python3 tools/blog_from_docx.py path/to/TrustGap_Blog_Series.docx
    python3 tools/security.py && python3 tools/seo.py

The document: each post starts with a Heading 1 (its headline), then its image, then the lines
"Suggested slug: /learn/<name>.html" and "Suggested meta description: …", then the article (Heading 2/3,
paragraphs, list items) and a last line "CTA: …". Anything before the first post is ignored.

Writes:
  docs/learn/<name>.html          one page per post (the site's own header, menu and footer)
  docs/assets/images/blog/<name>.jpg
  docs/learn/posts.json           the list of posts (newest first), read by this script next time
  docs/learn/index.html           the blog page: every post as a card
  docs/index.html                 the home page's "From the blog" section: the first three posts
Posts already on the site that aren't in the document (EXTRA_POSTS) are listed on the blog page too.
"""
import html
import json
import re
import sys
from datetime import date
from pathlib import Path

import docx
from docx.oxml.ns import qn
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
# A picture here named <slug>.jpg (or .png) is used instead of the one in the document.
REPLACEMENTS = Path(__file__).resolve().parent / 'blog-images'
DOCS = ROOT / 'docs'
LEARN = DOCS / 'learn'
IMAGES = DOCS / 'assets' / 'images' / 'blog'
TODAY = date.today().isoformat()

# Posts that live elsewhere on the site, shown on the blog page after the ones from the document.
EXTRA_POSTS = [{
    'href': 'blackfriday-2026.html', 'title': 'Black Friday 2026: spot the scam before you pay',
    'description': 'How to spot buyer, seller and delivery scams in Nigerian social commerce this Black Friday, and how to make a deal clearer before you pay.',
    'image': 'assets/images/blog/blackfriday-2026.jpg', 'minutes': 6, 'date': '2026-11-20',
}]

# Wording brought up to date with how TrustGap works now (the document asks for this when the product changes).
UPDATES = {
    'The buyer reviews the deal and pays through the payment provider’s secure page.':
        'The buyer reviews the deal and pays through the secure payment step on the TrustGap deal link.',
    'TrustGap’s current standard inspection window is 24 hours, and the exact window is shown on the deal before payment.':
        'The seller sets the inspection window for each deal, from 12 hours to 3 days (24 hours on most deals), and the exact window is shown on the deal before payment.',
    'Review the link and pay only on the secure payment page connected to that deal.':
        'Review the link and pay only through the payment step on that deal link: the account number or payment page it shows you.',
    'TrustGap’s current standard window is 24 hours.':
        'Most deals give 24 hours; the exact window, set by the seller, is shown on the deal before you pay.',
    'TrustGap’s current standard inspection window is 24 hours from handover.':
        'The inspection window starts at handover. Most deals give 24 hours; the seller sets it between 12 hours and 3 days, and it is shown on the deal before payment.',
}

# The buttons under each post, chosen from what its "CTA:" line mentions.
CTA_LINKS = [
    (r'how TrustGap works|five-step process|TrustGap handles delivery', 'how.html', 'See how TrustGap works'),
    (r'check (?:a|the|a Black Friday) deal|Deal Safety Check', 'check.html', 'Check a deal before you pay'),
    (r'Spot the Scam', 'quiz.html', 'Play Spot the Scam'),
    (r'protects buyers|buyer-protection|buyer and seller workflows', 'buyers.html', 'How buyers are protected'),
    (r'Sell with payment secured|seller account|seller workflows', 'sellers.html', 'Sell with payment secured'),
    (r'disputes', 'legal/disputes.html', 'Returns, refunds and disputes'),
    (r'early access', 'early-access.html', 'Get early access'),
]

e = lambda s: html.escape(str(s), quote=True)


def runs_html(p):
    """A paragraph's text, keeping bold and italic."""
    out = []
    for r in p.runs:
        t = e(r.text)
        if not t:
            continue
        if r.bold:
            t = f'<strong>{t}</strong>'
        if r.italic:
            t = f'<em>{t}</em>'
        out.append(t)
    return ''.join(out).strip()


def read_posts(path):
    d = docx.Document(path)
    rels = {r.rId: r for r in d.part.rels.values()}
    posts, post = [], None
    for p in d.paragraphs:
        style, text = p.style.name, p.text.strip()
        blips = [b.get(qn('r:embed')) for b in p._p.iter(qn('a:blip'))]
        if style.endswith('Heading1'):
            if post:
                posts.append(post)
            post = {'title': re.sub(r'^\d+\.\s*', '', text), 'blocks': [], 'image': None, 'slug': None, 'description': '', 'cta': ''}
            continue
        if post is None:
            continue
        if blips and not post['image']:
            post['image'] = rels[blips[0]].target_part.blob
        if not text:
            continue
        if text.startswith('Suggested slug:'):
            post['slug'] = re.search(r'learn/([\w-]+)\.html', text).group(1)
        elif text.startswith('Suggested meta description:'):
            post['description'] = text.split(':', 1)[1].strip()
        elif text.startswith('CTA:'):
            post['cta'] = text.split(':', 1)[1].strip()
        elif style.endswith('Heading2'):
            post['blocks'].append(('h2', e(text)))
        elif style.endswith('Heading3'):
            post['blocks'].append(('h3', e(text)))
        elif 'List' in style:
            post['blocks'].append(('li', runs_html(p)))
        else:
            body = runs_html(p)
            for old, new in UPDATES.items():
                body = body.replace(e(old), e(new))
            post['blocks'].append(('p', body))
    if post:
        posts.append(post)
    posts = [p for p in posts if p['slug']]
    for p in posts:
        words = sum(len(re.sub(r'<[^>]+>', '', b).split()) for _, b in p['blocks'])
        p['minutes'] = max(2, round(words / 200))
    return posts


def save_image(blob, slug):
    IMAGES.mkdir(parents=True, exist_ok=True)
    from io import BytesIO
    own = next((f for f in (REPLACEMENTS / f'{slug}.jpg', REPLACEMENTS / f'{slug}.png') if f.exists()), None)
    im = Image.open(own if own else BytesIO(blob)).convert('RGB')
    if im.width > 1200:
        im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
    out = IMAGES / f'{slug}.jpg'
    im.save(out, 'JPEG', quality=84, optimize=True, progressive=True)
    return f'assets/images/blog/{slug}.jpg', im.size


def body_html(blocks):
    out, in_list = [], False
    for kind, content in blocks:
        if kind == 'li' and not in_list:
            out.append('<ul>')
            in_list = True
        if kind != 'li' and in_list:
            out.append('</ul>')
            in_list = False
        out.append(f'<li>{content}</li>' if kind == 'li' else f'<{kind}>{content}</{kind}>')
    if in_list:
        out.append('</ul>')
    return '\n    '.join(out)


def cta_html(cta, up):
    links = []
    for pattern, href, label in CTA_LINKS:
        if re.search(pattern, cta, re.I) and href not in [h for h, _ in links]:
            links.append((href, label))
    links = links[:3] or [('how.html', 'See how TrustGap works')]
    buttons = ''.join(f'<a class="btn {"btn-primary" if i == 0 else "btn-secondary"}" href="{up}{href}">{e(label)}</a>' for i, (href, label) in enumerate(links))
    return f'''<aside class="post-cta">
      <p class="eyebrow">Your next deal</p>
      <p>{e(cta)}</p>
      <div class="cta-row">{buttons}</div>
    </aside>'''


def card(post, up, heading='h3'):
    return f'''<a class="post-card" href="{up}{post['href']}">
        <img src="{up}{post['image']}" alt="" loading="lazy" width="600" height="338">
        <span class="post-card-body"><{heading}>{e(post['title'])}</{heading}>
        <span class="post-card-dek">{e(post['description'])}</span>
        <span class="post-card-meta">{post['minutes']} min read</span></span></a>'''


HEAD = '''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
  <meta name="description" content="{description}">
  <link rel="icon" href="../assets/favicon.png" type="image/png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,500;0,600;0,700;0,800;1,600;1,700&family=JetBrains+Mono:wght@500&family=Roboto:wght@400;500;700&display=swap" media="print" data-font>
  <noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,500;0,600;0,700;0,800;1,600;1,700&family=JetBrains+Mono:wght@500&family=Roboto:wght@400;500;700&display=swap"></noscript>
  <meta name="theme-color" content="#0B1B3D">
  <link rel="stylesheet" href="../assets/styles.css">
</head>
<body class="site">
<main id="app">
'''
FOOT = '''</main>
<script type="module" src="../assets/js/pages/static.js"></script>
</body>
</html>
'''


def post_page(post, others):
    more = ''.join(card(o, '../') for o in others[:3])
    return HEAD.format(title=e(f"{post['title']} · TrustGap"), description=e(post['description'])) + f'''
  <section class="page-hero post-hero"><div class="container post-narrow">
    <p class="eyebrow"><a href="index.html">TrustGap Blog</a></p>
    <h1>{e(post['title'])}</h1>
    <p>{e(post['description'])}</p>
    <p class="post-meta">By the TrustGap team · <time datetime="{post['date']}">{date.fromisoformat(post['date']).strftime('%-d %B %Y')}</time> · {post['minutes']} min read</p>
  </div></section>
  <article class="section post"><div class="container post-narrow">
    <figure class="post-figure"><img src="../{post['image']}" alt="{e(post['title'])}" width="{post['width']}" height="{post['height']}"></figure>
    {body_html(post['blocks'])}
    {cta_html(post['cta'], '../')}
  </div></article>
  <section class="section alt"><div class="container">
    <h2>More from the TrustGap Blog</h2>
    <div class="post-grid">{more}</div>
    <p style="margin-top:20px"><a href="index.html">All articles →</a></p>
  </div></section>
''' + FOOT


def blog_index(posts):
    cards = ''.join(card(p, '../', 'h2') for p in posts)
    return HEAD.format(title='TrustGap Blog: buy and sell safely online in Nigeria',
                       description='Guides to safe buying and selling on WhatsApp, Instagram and TikTok in Nigeria: how protected payments work, common scams, delivery, inspection and what to do when something goes wrong.') + f'''
  <section class="page-hero"><div class="container">
    <p class="eyebrow">TrustGap Blog</p>
    <h1>Buy and sell safely online in Nigeria</h1>
    <p>Practical guides for buyers and sellers on WhatsApp, Instagram and TikTok: protected payments, delivery, inspection, and how to spot a scam before you pay.</p>
  </div></section>
  <section class="section"><div class="container">
    <div class="post-grid">{cards}</div>
  </div></section>
''' + FOOT


def home_section(posts):
    cards = ''.join(card(p, '') for p in posts[:3])
    return f'''<!-- blog:start (written by tools/blog_from_docx.py) -->
  <section class="section" id="blog">
    <div class="container">
      <h2>Buy and sell safely online</h2>
      <div class="post-grid">{cards}</div>
      <p style="margin-top:20px"><a class="btn btn-secondary" href="learn/index.html">All articles</a></p>
    </div>
  </section>
  <!-- blog:end -->'''


def main(path):
    posts = read_posts(path)
    LEARN.mkdir(exist_ok=True)
    for p in posts:
        p['image'], (p['width'], p['height']) = save_image(p['image'], p['slug'])
        p['href'] = f"learn/{p['slug']}.html"
        p['date'] = TODAY
    listed = [{k: p[k] for k in ('href', 'title', 'description', 'image', 'minutes', 'date')} for p in posts] + EXTRA_POSTS
    for i, p in enumerate(posts):
        others = [o for o in listed if o['href'] != p['href']]
        others = others[i:] + others[:i]  # a different three under each post
        (LEARN / f"{p['slug']}.html").write_text(post_page(p, others), encoding='utf-8')
    (LEARN / 'index.html').write_text(blog_index(listed), encoding='utf-8')
    (LEARN / 'posts.json').write_text(json.dumps(listed, ensure_ascii=False, indent=1), encoding='utf-8')
    home = (DOCS / 'index.html').read_text(encoding='utf-8')
    block = home_section(listed)
    if '<!-- blog:start' in home:
        home = re.sub(r'<!-- blog:start.*?<!-- blog:end -->', lambda _: block, home, flags=re.S)
    else:
        home = home.replace('  <!-- ============================================================ FAQ -->', '  ' + block + '\n\n  <!-- ============================================================ FAQ -->', 1)
    (DOCS / 'index.html').write_text(home, encoding='utf-8')
    print(f'{len(posts)} posts, blog page and home section written. Now run: python3 tools/security.py && python3 tools/seo.py')


if __name__ == '__main__':
    main(sys.argv[1])
