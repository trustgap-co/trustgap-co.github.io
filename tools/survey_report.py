#!/usr/bin/env python3
"""Builds the survey report page (docs/learn/trust-gap-survey-2026.html) from the report's Word file,
with charts, headline figures and highlighted statements, and adds it to the blog.

    python3 tools/survey_report.py "The Trust Gap in Social Commerce ….docx" cover.jpg
    python3 tools/security.py && python3 tools/seo.py

Needs pandoc. The figures for the charts are below (CHARTS), copied from the report; the text comes
from the Word file. Charts are plain HTML and CSS (no chart library), each with a table view.
"""
import html
import json
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blog_from_docx as blog  # noqa: E402

SLUG = 'trust-gap-survey-2026'
DATE = '2026-11-30'
TITLE = 'The Trust Gap in Social Commerce: What 409 Shoppers and Sellers Told Us'
DESCRIPTION = ('TrustGap survey report: 409 buyers and sellers on scams, hesitation, payment habits and the '
               'protection they want before paying an online seller in Nigeria.')
e = html.escape

# Each chart: title, what the percentages are of, and (label, count) rows. Percentages are worked out
# from the count and the number who answered, as in the report.
CHARTS = {
    'roles': ('Who answered the survey', 409, 'Share of 409 valid respondents', [
        ('Buyers', 346), ('Both buyers and sellers', 46), ('Sellers', 9), ('Curious about the idea', 8)]),
    'ages': ('Age of respondents', 409, 'Share of 409 valid respondents; the rest gave another age group or none', [
        ('25 to 34', 173), ('18 to 24', 133), ('35 to 44', 51), ('Under 18', 9)]),
    'channels': ('Where respondents shop online', 371, 'Share of 371 respondents; more than one answer allowed', [
        ('Jumia or Konga', 170), ('WhatsApp', 160), ('TikTok', 114), ('Facebook', 107), ('Instagram', 95), ('Independent websites', 67)]),
    'scams': ('Have you been scammed or had a payment problem?', 371, 'Share of 371 respondents', [
        ('Yes, I paid and received nothing', 117), ('No', 93), ('Received a fake, damaged, incomplete or different item', 65),
        ('Nearly scammed, but avoided it', 65), ('A payment or delivery problem', 29)]),
    'happened': ('What happened in the bad experience', 308, 'Share of 308 answers', [
        ('Seller stopped responding', 79), ('Wrong or different item', 40), ('Item never arrived', 37), ('Fake or counterfeit item', 32),
        ('Delivery problem', 32), ('Payment problem', 20), ('Damaged item', 16), ('Refund problem', 15)]),
    'hesitation': ('What makes respondents hesitate to buy', 369, 'Share of 369 respondents; more than one answer allowed', [
        ('The item may not match the pictures', 147), ('The seller may disappear', 119), ('Not knowing the seller well', 118),
        ('No clear return or refund process', 83), ('Not sure the payment is safe', 76), ('Not trusting the delivery process', 67), ('Unclear fees', 26)]),
    'payment': ('How respondents usually pay', 401, 'Share of 401 respondents; more than one answer allowed', [
        ('Bank transfer', 282), ('Cash on delivery', 84), ('Debit card', 83), ('Mobile wallet', 55), ('Payment link', 37)]),
    'protection': ('The protection respondents want most', 401, 'Share of 401 respondents', [
        ('Payment held until delivery steps are completed', 135), ('Seller identity check', 103), ('All of the above', 55),
        ('Delivery tracking', 36), ('Ability to inspect before release', 26), ('Clear dispute and refund process', 14)]),
    'trust': ('What would make a transaction service feel trustworthy', 369, 'Share of 369 respondents; more than one answer allowed', [
        ('Seller verification', 167), ('Reviews from other buyers', 153), ('Visible customer support', 142), ('Clear refund rules', 131),
        ('Known payment partner', 124), ('Known delivery partner', 116), ('Clear fees', 104)]),
    'likely': ('How likely respondents are to use TrustGap', 369, 'Share of 369 standard ratings', [
        ('Very likely', 220), ('Likely', 111), ('Neutral or unlikely', 38)]),
}

TILES = [
    ('409', 'valid responses', '30 October to 12 November 2026'),
    ('31.5%', 'paid and received nothing', '117 of 371 respondents'),
    ('70.3%', 'pay by bank transfer', '282 of 401 respondents'),
    ('89.7%', 'likely to use TrustGap', '331 of 369 ratings'),
]

QUOTES = {
    'intro': 'The gap is not only about where money is held. It is about the lack of visibility and accountability across the whole journey from agreement to delivery and handover.',
    'trust': 'Trust is not only a brand feeling. It is the ability to see who is involved, what was agreed, which partners are responsible, what has happened to the delivery, what support is available, and what happens if the agreement fails.',
    'end': 'The goal is not merely to hold money. The goal is to make the transaction visible enough for both sides to know what is happening and what should happen next.',
}


def pct(n, of):
    return f'{n / of * 100:.1f}%'


def chart(key):
    title, of, sub, rows = CHARTS[key]
    top = max(n for _, n in rows) / of * 100
    scale = min(100, (int(top // 10) + 1) * 10)  # the axis runs to the next 10%
    items = ''.join(
        f'<li class="bar-row" tabindex="0" data-tip="{e(label)}: {n} of {of} ({pct(n, of)})">'
        f'<span class="bar-label">{e(label)}</span>'
        f'<span class="bar-track"><span class="bar-fill" style="width:{n / of * 100 / scale * 100:.2f}%"></span></span>'
        f'<span class="bar-value">{pct(n, of)}</span></li>'
        for label, n in rows)
    table = ''.join(f'<tr><th scope="row">{e(label)}</th><td>{n}</td><td>{pct(n, of)}</td></tr>' for label, n in rows)
    return f'''<figure class="chart" id="chart-{key}">
      <figcaption><h3>{e(title)}</h3><p>{e(sub)}</p></figcaption>
      <ol class="bars">{items}</ol>
      <details class="chart-table"><summary>Show as a table</summary>
        <table><thead><tr><th scope="col">Answer</th><th scope="col">People</th><th scope="col">Share</th></tr></thead><tbody>{table}</tbody></table></details>
    </figure>'''


def tiles():
    return '<div class="report-stats">' + ''.join(
        f'<div class="report-stat"><span class="report-stat-label">{e(label)}</span><strong>{v}</strong><small>{e(note)}</small></div>'
        for v, label, note in TILES) + '</div>'


def quote(key):
    return f'<blockquote class="report-quote"><p>{e(QUOTES[key])}</p></blockquote>'


def sections(path):
    out = subprocess.run(['pandoc', str(path), '-t', 'html5', '--wrap=none'], check=True, capture_output=True, text=True).stdout
    out = re.sub(r'<h1[^>]*>.*?</h1>', '', out, flags=re.S)
    out = re.sub(r'</?span[^>]*>', '', out)
    out = re.sub(r' (id|class)="[^"]*"', '', out)
    # TrustGap's own wording never calls itself escrow (see SETUP: words we use).
    out = re.sub(r'<li>\s*<p>(.*?)</p>\s*</li>', r'<li>\1</li>', out, flags=re.S)
    out = out.replace('rather than only an escrow service', 'rather than only a service that holds payments')
    parts = re.split(r'(<h2>.*?</h2>)', out, flags=re.S)
    intro, rest = parts[0], parts[1:]
    return intro, [(re.sub(r'<.*?>', '', rest[i]), rest[i + 1]) for i in range(0, len(rest), 2)]


def drop_first_list(body):
    return re.sub(r'<ul>.*?</ul>', '', body, count=1, flags=re.S)


def after_paragraph(body, n, extra):
    """Inserts extra after the n-th paragraph (1-based) of a section."""
    ends = [m.end() for m in re.finditer(r'</p>', body)]
    at = ends[min(n, len(ends)) - 1]
    return body[:at] + extra + body[at:]


def build_body(intro, secs):
    intro = re.sub(r'<p><em>.*?</em></p>', '', intro, flags=re.S)  # the date line goes in the page header
    # The conclusion of the introduction becomes the highlighted statement under the headline figures.
    intro = re.sub(r'<p>The results point to a clear conclusion:.*?</p>', '<p>The results point to a clear conclusion.</p>', intro, flags=re.S)
    html_out = [intro, tiles(), quote('intro')]
    for heading, body in secs:
        h = heading.lower()
        if h.startswith('the headline findings'):
            body = body.replace('<ul>', '<ul class="report-findings">', 1)
        elif h.startswith('who responded'):
            body = after_paragraph(body, 1, chart('roles'))
            body = after_paragraph(body, 3, chart('ages'))
        elif h.startswith('online shopping'):
            body = after_paragraph(body, 1, chart('channels'))
        elif h.startswith('the most serious failure'):
            body = after_paragraph(body, 1, chart('scams'))
        elif h.startswith('communication breaks down'):
            body = drop_first_list(body)
            body = after_paragraph(body, 2, chart('happened'))
        elif h.startswith('buyers hesitate'):
            body = drop_first_list(body)
            body = after_paragraph(body, 2, chart('hesitation'))
        elif h.startswith('bank transfer is familiar'):
            body = after_paragraph(body, 1, chart('payment'))
        elif h.startswith('what protection'):
            body = drop_first_list(body)
            body = after_paragraph(body, 3, chart('protection'))
        elif h.startswith('trust is built'):
            body = drop_first_list(body)
            body = re.sub(r'<p>This points to a practical definition of trust\..*?</p>', '<p>This points to a practical definition of trust.</p>' + quote('trust'), body, flags=re.S)
            body = after_paragraph(body, 1, chart('trust'))
        elif h.startswith('what this means'):
            body = re.sub(r'<ol[^>]*>', '<ol class="report-journey">', body, count=1)
        elif h.startswith('strong interest'):
            body = after_paragraph(body, 1, chart('likely'))
        elif h.startswith('conclusion'):
            body = body.replace('<p>That is the trust gap.</p>', '<p class="report-callout">That is the trust gap.</p>')
            body = re.sub(r'<p>TrustGap is being built to connect.*?</p>',
                          lambda m: m.group(0).replace(' The goal is not merely to hold money. The goal is to make the transaction visible enough for both sides to know what is happening and what should happen next.', '') + quote('end'), body, flags=re.S)
        elif h.startswith('limitations') or h.startswith('methodology'):
            body = f'<div class="report-small">{body}</div>'
        html_out.append(f'<h2>{e(heading)}</h2>{body}')
    return '\n'.join(html_out)


def main(docx_path, cover_path):
    intro, secs = sections(docx_path)
    image = f'assets/images/blog/{SLUG}.jpg'
    im = Image.open(cover_path).convert('RGB')
    if im.width > 1200:
        im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
    im.save(blog.DOCS / image, quality=85, optimize=True, progressive=True)
    words = len(re.sub(r'<.*?>', ' ', re.sub(r'<figure.*?</figure>', '', build_body(intro, secs), flags=re.S)).split())
    post = {'href': f'learn/{SLUG}.html', 'title': TITLE, 'description': DESCRIPTION, 'image': image,
            'minutes': max(1, round(words / 230)), 'date': DATE}

    listed = [p for p in json.loads((blog.LEARN / 'posts.json').read_text(encoding='utf-8')) if p['href'] != post['href']]
    listed = [post] + listed
    others = listed[1:4]
    more = ''.join(blog.card(o, '../') for o in others)
    page = blog.HEAD.format(title=e(f'{TITLE} · TrustGap'), description=e(DESCRIPTION)) + f'''
  <section class="page-hero post-hero"><div class="container post-narrow">
    <p class="eyebrow"><a href="index.html">TrustGap Blog</a> · Survey report</p>
    <h1>{e(TITLE)}</h1>
    <p>{e(DESCRIPTION)}</p>
    <p class="post-meta">By the TrustGap team · <time datetime="{DATE}">30 November 2026</time> · {post['minutes']} min read · Responses collected 30 October to 12 November 2026</p>
  </div></section>
  <article class="section post report"><div class="container post-narrow">
    <figure class="post-figure"><img src="../{image}" alt="Two people reaching across a gap between two cliffs to shake hands" width="{im.width}" height="{im.height}"></figure>
    {build_body(intro, secs)}
    <aside class="post-cta">
      <p class="eyebrow">Help us close the gap</p>
      <p>Join the early-access list and help us build a safer, more visible way to buy and sell online. Joining doesn’t guarantee access or free use.</p>
      <div class="cta-row"><a class="btn btn-primary" href="../early-access.html">Join the early-access list</a><a class="btn btn-secondary" href="../how.html">See how TrustGap works</a></div>
    </aside>
  </div></article>
  <section class="section alt"><div class="container">
    <h2>More from the TrustGap Blog</h2>
    <div class="post-grid">{more}</div>
    <p style="margin-top:20px"><a href="index.html">All articles →</a></p>
  </div></section>
''' + blog.FOOT.replace('<script type="module" src="../assets/js/pages/static.js"></script>',
                        '<script type="module" src="../assets/js/pages/static.js"></script>\n<script type="module" src="../assets/js/report.js"></script>')
    (blog.LEARN / f'{SLUG}.html').write_text(page, encoding='utf-8')
    (blog.LEARN / 'posts.json').write_text(json.dumps(listed, ensure_ascii=False, indent=1), encoding='utf-8')
    (blog.LEARN / 'index.html').write_text(blog.blog_index(listed), encoding='utf-8')
    home = (blog.DOCS / 'index.html').read_text(encoding='utf-8')
    home = re.sub(r'<!-- blog:start.*?<!-- blog:end -->', lambda _: blog.home_section(listed), home, flags=re.S)
    (blog.DOCS / 'index.html').write_text(home, encoding='utf-8')
    print(f'Written learn/{SLUG}.html ({post["minutes"]} min read). Now run: python3 tools/security.py && python3 tools/seo.py')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
