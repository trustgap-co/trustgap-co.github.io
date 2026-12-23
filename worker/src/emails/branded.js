// Every TrustGap email as HTML in TrustGap's colours (navy, gold, the site's blues), built from the
// message's text when it has no hand-made HTML of its own (the founder's welcome emails do: see
// founder.js). Tables and inline styles only, which every email app understands; a plain-text version
// always goes with it.
export const COLORS = { NAVY: '#0B1B3D', INK: '#1F2A44', MUTED: '#4A5878', GOLD: '#F4B740', BG: '#F4F7FC', LINE: '#DCE3EF', LINK: '#2350B0', SKY: '#9DB9F5' };
const { NAVY, INK, MUTED, BG, LINE, LINK, SKY } = COLORS;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const URL_RE = /https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/g;

// The main link's button label, from where it goes.
function buttonLabel(url) {
  if (/track\.html/.test(url)) return 'Open your order';
  if (/pay\.html/.test(url)) return 'Open the payment link';
  if (/\/seller\/order\.html/.test(url)) return 'Open the order';
  if (/\/seller\//.test(url)) return 'Go to my dashboard';
  if (/\/admin\//.test(url)) return 'Open in admin';
  if (/\/team\//.test(url)) return 'Open the task';
  if (/rider\.html/.test(url)) return 'Open the delivery';
  return 'Open TrustGap';
}

export const emailButton = (href, label) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 4px"><tr>
  <td style="border-radius:10px;background:${NAVY}"><a href="${esc(href)}" style="display:inline-block;padding:13px 22px;font:600 16px Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;border-radius:10px">${esc(label)}</a></td></tr></table>`;

// The navy header every email shares: the TrustGap shield (a small PNG on the site, since email apps
// don't show SVG) and the name in text, so it still reads "TrustGap" when pictures are turned off, then
// a thin strip in the shield's blues (a plain blue where an email app ignores gradients).
export const emailHeader = (site, label = '') => `<tr><td style="background:${NAVY};padding:18px 28px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
      <td width="34" style="width:34px;padding-right:10px;vertical-align:middle"><img src="${esc(site)}/assets/images/brand/email-shield.png" width="32" height="35" alt="" style="display:block;border:0"></td>
      <td style="vertical-align:middle;font:700 24px Arial,Helvetica,sans-serif;color:#FFFFFF;letter-spacing:-0.3px">Trust<span style="font-weight:400">Gap</span></td>
      ${label ? `<td align="right" style="vertical-align:middle;font:600 12px Arial,Helvetica,sans-serif;color:${SKY}">${esc(label)}</td>` : ''}
    </tr></table></td></tr>
  <tr><td style="height:4px;background:#4F8FD6;background-image:linear-gradient(90deg,#234B7C,#29689D,#40B0E6);font-size:0;line-height:0">&nbsp;</td></tr>
`;

// The frame every email shares: navy header with the TrustGap shield and name, white card, soft footer.
export function emailLayout(ctx, { preheader = '', heading = '', body, footer = '' }) {
  const site = ctx.config.siteUrl;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(heading || 'TrustGap')}</title></head>
<body style="margin:0;padding:0;background:${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${BG}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid ${LINE}">
${emailHeader(site, 'Payment secured')}
  <tr><td style="padding:26px 28px 22px">
    ${heading ? `<h1 style="margin:0 0 14px;font:700 22px/29px Arial,Helvetica,sans-serif;color:${NAVY}">${esc(heading)}</h1>` : ''}
    ${body}
  </td></tr>
  <tr><td style="background:${BG};padding:18px 28px;font:12px/18px Arial,Helvetica,sans-serif;color:${MUTED}">
    ${footer ? `${footer}<br>` : ''}TrustGap: payment protection and delivery for WhatsApp, Instagram and Facebook deals in Nigeria.
    <a href="${esc(site)}" style="color:${MUTED}">${esc(site.replace(/^https?:\/\//, ''))}</a></td></tr>
</table></td></tr></table></body></html>`;
}

// Text as email HTML: paragraphs, clickable links, and the first link also as a button.
export function textToHtml(text, { note = true } = {}) {
  const plain = String(text || '').trim();
  const links = plain.match(URL_RE) || [];
  const linked = esc(plain).replace(/https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/g, (u) => `<a href="${u}" style="color:${LINK};word-break:break-all">${u}</a>`);
  const paras = linked.split(/\n{2,}/).map((para) => `<p style="margin:0 0 14px;font:16px/25px Arial,Helvetica,sans-serif;color:${INK}">${para.replace(/\n/g, '<br>')}</p>`).join('');
  return `${paras}${links[0] ? emailButton(links[0].replace(/&amp;/g, '&'), buttonLabel(links[0])) : ''}${note
    ? `<p style="margin:18px 0 0;font:13px/20px Arial,Helvetica,sans-serif;color:${MUTED}">Questions? Reply to this email or contact TrustGap support. We never ask for your PIN, password or card details by email.</p>` : ''}`;
}

// An order update, PIN, receipt or alert: its text (the same words as the SMS) as a branded email.
export function brandedEmail(ctx, { subject, text }) {
  const plain = String(text || '').replace(/^TrustGap:\s*/, '').trim();
  return {
    html: emailLayout(ctx, { preheader: plain.slice(0, 110), heading: subject || 'TrustGap', body: textToHtml(plain), footer: 'You’re getting this because of a TrustGap deal or account.' }),
    text: plain,
  };
}
