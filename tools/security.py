#!/usr/bin/env python3
"""Browser protections for every page of the website (GitHub Pages can't send security headers, so
they go in each page's <head>). Run from the repo root after adding a page or changing API_URL:

    python3 tools/security.py

Between <!-- security:start --> and <!-- security:end --> it writes:
  - a Content Security Policy: scripts only from the site itself, Google Analytics and the Meta Pixel;
    connections only to the site, the TrustGap API (API_URL in docs/assets/js/config.js) and analytics;
    no plugins, no frames, forms post only to the site.
  - a referrer rule: private pages (payment, tracking, rider, seller, admin, team: the ones marked
    noindex) send no referrer at all; public pages send only the site's address to other sites.
The frame guard (pages never run inside another site's frame) is in docs/assets/js/core.js.
Running it again replaces its own block; nothing is duplicated.
"""
import re
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / 'docs'
config = (DOCS / 'assets/js/config.js').read_text(encoding='utf-8')
api = re.findall(r"'(https://[^']+)'", config)
API = ' '.join(sorted(set(a.rstrip('/') for a in api)))

CSP = '; '.join([
    "default-src 'self'",
    # Google Tag Manager + GA4, as Google documents them for a Content Security Policy (container,
    # preview mode / Tag Assistant, GA4 with Google signals, and the Google tag's helper frame).
    # Google's list (developers.google.com/tag-platform/security/guides/csp): GA4 with ads features
    # and Google signals, Google Ads conversions/remarketing/Conversion Linker and user-data beacons.
    # TikTok pixel: loaded by analytics.js (a GTM Custom HTML tag would be blocked).
    # Google's own country domains can't be wildcarded, so the ones TrustGap's visitors use are listed.
    "script-src 'self' https://*.googletagmanager.com https://tagmanager.google.com https://www.googleadservices.com https://www.google.com https://connect.facebook.net https://analytics.tiktok.com https://ads.tiktok.com https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://www.googletagmanager.com https://tagmanager.google.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https: http://localhost:8787",
    f"connect-src 'self' {API} http://localhost:8787 https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.google.com https://*.google.com.ng https://*.google.co.uk https://*.g.doubleclick.net https://ad.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com https://*.facebook.com https://analytics.tiktok.com https://ads.tiktok.com https://*.tiktokw.us https://api.web3forms.com https://challenges.cloudflare.com",
    "media-src 'self' blob:",
    "frame-src https://challenges.cloudflare.com https://www.googletagmanager.com https://td.doubleclick.net https://*.doubleclick.net",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
])

count = 0
for path in sorted(DOCS.rglob('*.html')):
    page = path.read_text(encoding='utf-8')
    page = re.sub(r'\n?[ \t]*<!-- security:start.*?<!-- security:end -->', '', page, flags=re.S)
    private = 'name="robots" content="noindex"' in page
    block = '\n'.join([
        '  <!-- security:start (written by tools/security.py) -->',
        f'  <meta http-equiv="Content-Security-Policy" content="{CSP}">',
        f'  <meta name="referrer" content="{"no-referrer" if private else "strict-origin-when-cross-origin"}">',
        '  <!-- security:end -->',
    ])
    page, n = re.subn(r'(<meta charset="utf-8">)', lambda m: m.group(1) + '\n' + block, page, count=1)
    if not n:
        raise SystemExit(f'{path}: no <meta charset="utf-8"> to put the protections after')
    path.write_text(page, encoding='utf-8')
    count += 1
print(f'protections written to {count} pages')
