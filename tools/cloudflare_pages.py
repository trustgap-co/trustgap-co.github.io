#!/usr/bin/env python3
"""Builds the website for Cloudflare Pages, and a redirect pack for the old GitHub Pages address.

    python3 tools/cloudflare_pages.py                 (https://trustgap.co)
    python3 tools/cloudflare_pages.py https://trustgap.pages.dev

Makes, in dist/ (not part of the repository):
  cloudflare-pages/   the website (a copy of docs/ with every https://trustgap-co.github.io address
                      changed to the new one, plus Cloudflare's _headers and _redirects files). Upload this folder.
  github-redirects/   one small page per old address, which forwards a visitor (and their ?source=…
                      tracking) to the same page on the new address. Upload it to the
                      trustgap-co.github.io repository once GitHub restores the account, so links
                      already posted on social media keep working.
  *.zip               the same two folders, zipped.
"""
import pathlib
import re
import shutil
import sys

REDIRECTS = '/s/*  /profile  200\n'
ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / 'docs'
OLD = 'https://trustgap-co.github.io'
OLD_HOST = 'trustgap-co.github.io'
TEXT = {'.html', '.js', '.css', '.txt', '.xml', '.json', '.webmanifest', '.svg', '.md'}

# Security headers sent with every page (the pages also carry their own Content-Security-Policy).
# The camera is allowed for the site itself: buyers and sellers take evidence photos in the page.
HEADERS = """/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Content-Security-Policy: frame-ancestors 'none'
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
  Strict-Transport-Security: max-age=31536000

/assets/js/*
  Cache-Control: no-cache

/assets/*.css
  Cache-Control: no-cache

/assets/images/*
  Cache-Control: public, max-age=86400
"""


def build(base):
    base = base.rstrip('/')
    if not re.match(r'^https://[a-z0-9.-]+$', base):
        sys.exit(f'Give the new address like https://trustgap.pages.dev (got {base!r}).')
    dist = ROOT / 'dist'
    site = dist / 'cloudflare-pages'
    redirects = dist / 'github-redirects'
    shutil.rmtree(dist, ignore_errors=True)

    # 1. The website, with the new address everywhere.
    shutil.copytree(DOCS, site, ignore=shutil.ignore_patterns('.nojekyll', '.DS_Store'))
    changed = 0
    for f in site.rglob('*'):
        if f.is_file() and f.suffix in TEXT:
            s = f.read_text(encoding='utf-8')
            if OLD_HOST in s:
                # Full addresses first, then the bare name in text ("real links start with …", share pictures).
                f.write_text(s.replace(OLD, base).replace(OLD_HOST, base.split('://', 1)[1]), encoding='utf-8')
                changed += 1
    (site / '_headers').write_text(HEADERS, encoding='utf-8')
    # Seller trust profiles: trustgap.co/s/<name> shows profile.html, with the address kept as is.
    # (The target is /profile, not /profile.html, because Pages drops ".html" with a redirect.)
    (site / '_redirects').write_text(REDIRECTS, encoding='utf-8')

    # 2. The redirect pack for the old address: every page forwards to its twin, keeping ?query and #hash.
    pages = sorted(p.relative_to(DOCS).as_posix() for p in DOCS.rglob('*.html'))
    stub = '''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>TrustGap has moved</title><link rel="canonical" href="{to}">
<meta http-equiv="refresh" content="0; url={to}">
<script>location.replace({to_js} + location.search + location.hash);</script>
<style>body{{font:16px system-ui,sans-serif;background:#F4F7FC;color:#0B1B3D;text-align:center;padding:60px 20px}}a{{color:#2350B0}}</style>
</head><body><h1>TrustGap has moved</h1><p>Taking you to <a href="{to}">{to}</a></p></body></html>
'''
    for rel in pages:
        to = f'{base}/{rel}'.replace('/index.html', '/')
        out = redirects / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(stub.format(to=to, to_js=repr(to)), encoding='utf-8')
    # Anything else (an old photo or file link) lands on the same path at the new address.
    (redirects / '404.html').write_text(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">'
        '<title>TrustGap has moved</title>'
        f'<script>location.replace({base!r} + location.pathname + location.search + location.hash);</script>'
        f'</head><body><p>TrustGap has moved to <a href="{base}/">{base}</a></p></body></html>\n', encoding='utf-8')
    (redirects / '.nojekyll').write_text('', encoding='utf-8')
    (redirects / 'robots.txt').write_text(f'User-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n', encoding='utf-8')

    for folder in (site, redirects):
        shutil.make_archive(str(dist / f'trustgap-{folder.name}'), 'zip', folder)
    print(f'{base}: {changed} files updated; {len(pages)} redirect pages.\nUpload dist/cloudflare-pages/ (or dist/trustgap-cloudflare-pages.zip) to Cloudflare Pages.')


if __name__ == '__main__':
    build(sys.argv[1] if len(sys.argv) > 1 else 'https://trustgap.co')
