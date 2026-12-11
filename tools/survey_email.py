#!/usr/bin/env python3
"""The survey-results email for respondents, as HTML (TrustGap's email frame, with bar charts built from
tables, which every email app shows) and plain text.

    python3 tools/survey_email.py      → emails/survey-results-2026.html and .txt

Images and links point at https://trustgap.co, so deploy the website (with the report page and its
cover image) before sending.
"""
import html
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'emails'
SITE = 'https://trustgap.co'
REPORT = f'{SITE}/learn/trust-gap-survey-2026.html'
EARLY = f'{SITE}/early-access.html'
NAVY, INK, MUTED, GOLD, BG, LINE, LINK, BAR, TRACK, QUOTE = '#0B1B3D', '#1F2A44', '#4A5878', '#F4B740', '#F4F7FC', '#DCE3EF', '#2350B0', '#2350B0', '#E4EAF6', '#FFF4DD'
FONT = 'Arial,Helvetica,sans-serif'
e = html.escape

SUBJECT = 'What 409 people told us about trust in online shopping'
PREVIEW = 'Thank you for helping us understand what buyers and sellers need before a transaction feels safe.'

TILES = [('409', 'valid responses'), ('117', 'paid and received nothing'), ('70.3%', 'pay by bank transfer'), ('89.7%', 'likely to use TrustGap')]
CHARTS = [
    ('What went wrong for respondents', 'Share of 371 respondents', 371, [
        ('Paid and received nothing', 117), ('Fake, damaged, incomplete or different item', 65), ('Nearly scammed, but avoided it', 65), ('A payment or delivery problem', 29)]),
    ('What makes people hesitate to buy', 'Share of 369 respondents; more than one answer allowed', 369, [
        ('The item may not match the pictures', 147), ('The seller may disappear', 119), ('Not knowing the seller well', 118), ('No clear return or refund process', 83)]),
    ('The protection people want most', 'Share of 401 respondents', 401, [
        ('Payment held until delivery steps are completed', 135), ('Seller identity check', 103), ('All of the above', 55), ('Delivery tracking', 36)]),
]
JOURNEY = ['Protected payment', 'Seller verification', 'Courier coordination', 'Delivery tracking', 'Delivery evidence',
           'Handover confirmation or PIN', 'Buyer inspection', 'Dispute handling', 'Return coordination', 'Release or refund']


def p(text, size=16, color=INK, weight=400, margin='0 0 14px'):
    return f'<p style="margin:{margin};font:{weight} {size}px/{round(size * 1.55)}px {FONT};color:{color}">{text}</p>'


def tiles():
    cells = [f'''<td width="50%" valign="top" style="padding:{'6px 6px 6px 0' if i % 2 == 0 else '6px 0 6px 6px'}">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid {LINE};border-radius:10px"><tr><td style="padding:14px 16px">
        <div style="font:700 28px/32px {FONT};color:{NAVY}">{v}</div>
        <div style="font:14px/19px {FONT};color:{MUTED};padding-top:4px">{e(label)}</div></td></tr></table></td>''' for i, (v, label) in enumerate(TILES)]
    rows = ''.join(f'<tr>{cells[i]}{cells[i + 1]}</tr>' for i in (0, 2))
    return f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 18px">{rows}</table>'


def chart(title, sub, of, rows):
    top = max(n for _, n in rows) / of
    scale = min(1.0, (int(top * 10) + 1) / 10)
    body = ''
    for label, n in rows:
        share = n / of
        width = max(1, round(share / scale * 100))
        body += f'''<tr><td colspan="2" style="padding:8px 0 3px;font:14px/19px {FONT};color:{INK}">{e(label)}</td></tr>
        <tr><td style="padding:0 10px 0 0" width="100%">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
            <td width="{width}%" style="background:{BAR};height:14px;border-radius:0 4px 4px 0;font-size:0;line-height:0">&nbsp;</td>
            <td width="{100 - width}%" style="background:{TRACK};height:14px;font-size:0;line-height:0">&nbsp;</td></tr></table></td>
          <td align="right" style="font:700 14px/19px {FONT};color:{NAVY};white-space:nowrap">{share * 100:.1f}%</td></tr>'''
    return f'''<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid {LINE};border-radius:12px;margin:0 0 18px"><tr><td style="padding:16px 18px">
      <div style="font:700 16px/22px {FONT};color:{NAVY}">{e(title)}</div>
      <div style="font:13px/18px {FONT};color:{MUTED};padding:2px 0 6px">{e(sub)}</div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">{body}</table></td></tr></table>'''


def quote(text):
    return f'''<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 18px"><tr>
      <td style="background:{QUOTE};border-left:4px solid {GOLD};padding:14px 18px;font:600 17px/25px {FONT};color:{NAVY}">{text}</td></tr></table>'''


def journey():
    items = ''.join(f'''<tr><td width="30" valign="top" style="padding:4px 0"><div style="width:24px;height:24px;border-radius:12px;background:{BAR};color:#FFFFFF;font:700 12px/24px {FONT};text-align:center">{i}</div></td>
      <td style="padding:4px 0 4px 8px;font:15px/24px {FONT};color:{INK}">{e(step)}</td></tr>''' for i, step in enumerate(JOURNEY, 1))
    return f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 16px">{items}</table>'


def button(href, label, primary=True):
    bg, color, border = (NAVY, '#FFFFFF', NAVY) if primary else ('#FFFFFF', NAVY, NAVY)
    return f'''<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 8px"><tr>
      <td style="border-radius:10px;background:{bg};border:2px solid {border}"><a href="{href}" style="display:inline-block;padding:12px 22px;font:600 16px {FONT};color:{color};text-decoration:none;border-radius:10px">{e(label)}</a></td></tr></table>'''


def body():
    return ''.join([
        f'<img src="{SITE}/assets/images/blog/trust-gap-survey-2026.jpg" width="524" alt="Two people reaching across a gap between two cliffs to shake hands" style="display:block;width:100%;max-width:524px;height:auto;border-radius:10px;margin:0 0 20px">',
        p('Hi,'),
        p('Thank you for taking part in the TrustGap survey and for sharing your experience of buying and selling online.'),
        p('We received <strong>409 valid responses</strong>, including buyers, sellers and people who are curious about a safer way to complete online transactions. Your answers gave us a clearer picture of where trust breaks down.'),
        tiles(),
        p('Among the people who answered the relevant questions:', margin='0 0 10px'),
        chart(*CHARTS[0]),
        p('The most common problem after a bad transaction was that <strong>the seller stopped responding</strong> (79 of 308 answers, 25.6%).'),
        chart(*CHARTS[1]),
        p('<strong>70.3% of respondents who answered the payment question selected bank transfer</strong>, showing how important it is to make familiar payment methods safer and more accountable.'),
        chart(*CHARTS[2]),
        p('And <strong>89.7% of respondents who selected a standard likelihood rating said they were likely or very likely to use TrustGap.</strong>'),
        quote('People do not only want a place where money can be held. They want visibility across the whole transaction.'),
        p('That is why TrustGap is being built as more than a place to hold payment. The aim is to connect:', margin='0 0 8px'),
        journey(),
        p('In a TrustGap transaction, the payment is only one part of the journey. Buyers and sellers should be able to understand what was agreed, see what is happening with delivery, confirm the handover, and follow a clear process if the item is wrong, missing or not delivered.'),
        p('We are still building and validating the product, so we are not treating survey interest as a promise of adoption or as proof that every transaction problem has been solved. Your feedback will help us test the process carefully with real buyers and sellers.'),
        f'''<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 18px"><tr>
          <td style="background:{BG};border:1px solid {LINE};border-radius:10px;padding:14px 18px;font:15px/23px {FONT};color:{INK}">
          <strong>About early access:</strong> people who joined the early-access list may stand a chance to start using TrustGap free before public access. However, <strong>early access, eligibility, timing and free use are not confirmed yet.</strong> Any programme details will be communicated only after they have been finalised.</td></tr></table>''',
        p('Read the full report, with every chart and the method behind it:', margin='0 0 4px'),
        button(REPORT, 'Read the full survey report'),
        p('If you would like to stay involved, please keep an eye on future updates and continue telling us what would make you feel safer when buying or selling online.', margin='14px 0 4px'),
        button(EARLY, 'Join or update your early-access interest', primary=False),
        p('Thank you again for helping us build TrustGap around a real problem.', margin='16px 0 14px'),
        p(f'Best regards,<br><strong style="color:{NAVY}">The TrustGap Team</strong>', margin='0'),
    ])


def page():
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>{e(SUBJECT)}</title></head>
<body style="margin:0;padding:0;background:{BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{e(PREVIEW)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:{BG}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid {LINE}">
  <tr><td style="background:{NAVY};padding:18px 28px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
      <td width="34" style="width:34px;padding-right:10px;vertical-align:middle"><img src="{SITE}/assets/images/brand/email-shield.png" width="32" height="35" alt="" style="display:block;border:0"></td>
      <td style="vertical-align:middle;font:700 24px {FONT};color:#FFFFFF;letter-spacing:-0.3px">Trust<span style="font-weight:400">Gap</span></td>
      <td align="right" style="vertical-align:middle;font:600 12px {FONT};color:#9DB9F5">Survey results</td>
    </tr></table></td></tr>
  <tr><td style="height:4px;background:#4F8FD6;background-image:linear-gradient(90deg,#234B7C,#29689D,#40B0E6);font-size:0;line-height:0">&nbsp;</td></tr>
  <tr><td style="padding:26px 28px 22px">
    <h1 style="margin:0 0 16px;font:700 24px/31px {FONT};color:{NAVY}">You told us where online transactions break down</h1>
    {body()}
  </td></tr>
  <tr><td style="background:{BG};padding:18px 28px;font:12px/18px {FONT};color:{MUTED}">
    TrustGap is subject to the availability of its operating, payment and delivery partners. Survey findings reflect respondents’ reported experiences and preferences; they are not a guarantee of future product features, access or outcomes.<br><br>
    You are receiving this because you took part in the TrustGap survey. Reply to this email to stop these updates.<br>
    <a href="{SITE}" style="color:{MUTED}">trustgap.co</a> · <a href="mailto:hello@trustgap.co" style="color:{MUTED}">hello@trustgap.co</a></td></tr>
</table></td></tr></table></body></html>
'''


TEXT = f'''Subject: {SUBJECT}
Preview: {PREVIEW}

Hi,

Thank you for taking part in the TrustGap survey and for sharing your experience of buying and selling online.

We received 409 valid responses, including buyers, sellers and people who are curious about a safer way to complete online transactions. Your answers gave us a clearer picture of where trust breaks down.

Among the people who answered the relevant questions:

- 117 respondents said they had paid and received nothing.
- 65 said they had received a fake, damaged, incomplete or different item.
- The most common problem after a bad transaction was that the seller stopped responding.
- The biggest hesitation was that the item might not match the pictures.
- 70.3% of respondents who answered the payment question selected bank transfer, showing how important it is to make familiar payment methods safer and more accountable.
- The protection people wanted most was payment held until delivery steps are completed, followed by seller identity checks.
- 89.7% of respondents who selected a standard likelihood rating said they were likely or very likely to use TrustGap.

The message was clear: people do not only want a place where money can be held. They want visibility across the whole transaction.

That is why TrustGap is being built as more than a place to hold payment. The aim is to connect:

{chr(10).join('- ' + s for s in JOURNEY)}

In a TrustGap transaction, the payment is only one part of the journey. Buyers and sellers should be able to understand what was agreed, see what is happening with delivery, confirm the handover, and follow a clear process if the item is wrong, missing or not delivered.

We are still building and validating the product, so we are not treating survey interest as a promise of adoption or as proof that every transaction problem has been solved. Your feedback will help us test the process carefully with real buyers and sellers.

About early access: people who joined the early-access list may stand a chance to start using TrustGap free before public access. However, early access, eligibility, timing and free use are not confirmed yet. Any programme details will be communicated only after they have been finalised.

Read the full report: {REPORT}

If you would like to stay involved, please keep an eye on future updates and continue telling us what would make you feel safer when buying or selling online.

Join or update your early-access interest: {EARLY}

Thank you again for helping us build TrustGap around a real problem.

Best regards,
The TrustGap Team

TrustGap is subject to the availability of its operating, payment and delivery partners. Survey findings reflect respondents’ reported experiences and preferences; they are not a guarantee of future product features, access or outcomes.
'''

if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    (OUT / 'survey-results-2026.html').write_text(page(), encoding='utf-8')
    (OUT / 'survey-results-2026.txt').write_text(TEXT, encoding='utf-8')
    print('Written emails/survey-results-2026.html and .txt')
