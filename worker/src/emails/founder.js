// Emails from the founder (Tubalcain M.): the welcome every new seller gets, the welcome every
// early-access member gets, and the welcome every newsletter subscriber gets (tailored to buyer / seller / both). Built here as HTML (tables and inline
// styles, which every email app understands), with a plain-text version, and sent through the outbox
// (Make.com sends the email; see SETUP.md for the one setting it needs).
const NAVY = '#0B1B3D', INK = '#1F2A44', MUTED = '#4A5878', BG = '#F4F7FC', LINE = '#DCE3EF';
import { emailHeader } from './branded.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The story, told the same way everywhere (paragraphs).
const STORY = [
  'When I moved into my new apartment, I needed some kitchen items, so I went looking on Facebook Marketplace. One vendor had a full kitchen set with everything I needed, all for ₦35,000. The price was what caught my eye.',
  'I messaged her, and we agreed on the deal. Then she said I had to pay first, plus delivery, before she would send anything. I almost sent the money. Then a thought stopped me: an item this cheap could not be real. So I walked away.',
  'Later, it hit me. Maybe she was a scammer. Or maybe she was honest, and I just had no way to know, and she had no way to show me. There was a gap in trust between us, and it stopped a deal that might have been good for both of us.',
  'That is why I built TrustGap. It isn’t here to label anyone a scammer. It is here to close the trust gap that stops honest people from doing business online.',
];

const button = (href, label, primary = true) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0"><tr>
  <td style="border-radius:10px;background:${primary ? NAVY : '#FFFFFF'};${primary ? '' : `border:2px solid ${NAVY};`}">
  <a href="${esc(href)}" style="display:inline-block;padding:13px 22px;font:600 16px Arial,Helvetica,sans-serif;color:${primary ? '#FFFFFF' : NAVY};text-decoration:none;border-radius:10px">${esc(label)}</a></td></tr></table>`;

const bullets = (items) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">${items.map(([icon, title, text]) => `<tr>
  <td valign="top" style="width:34px;padding:8px 0;font-size:20px;line-height:24px">${icon}</td>
  <td valign="top" style="padding:8px 0;font:15px/23px Arial,Helvetica,sans-serif;color:${INK}"><strong style="color:${NAVY}">${esc(title)}</strong><br>${esc(text)}</td></tr>`).join('')}</table>`;

const p = (text, extra = '') => `<p style="margin:0 0 14px;font:16px/25px Arial,Helvetica,sans-serif;color:${INK};${extra}">${text}</p>`;

function layout(ctx, { preheader, heading, body, footer }) {
  const site = ctx.config.siteUrl;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${BG}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid ${LINE}">
${emailHeader(site, 'Payment secured')}
  <tr><td style="padding:28px 28px 8px">
    <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
      <td style="padding-right:14px"><img src="${esc(site)}/assets/images/founder.png" width="64" height="64" alt="Tubalcain M., founder of TrustGap" style="display:block;border-radius:50%;border:3px solid #4F8FD6"></td>
      <td style="font:14px/20px Arial,Helvetica,sans-serif;color:${MUTED}"><strong style="color:${NAVY};font-size:15px">Tubalcain M.</strong><br>Founder, TrustGap</td></tr></table>
    <h1 style="margin:22px 0 14px;font:700 24px/31px Arial,Helvetica,sans-serif;color:${NAVY}">${esc(heading)}</h1>
    ${body}
  </td></tr>
  <tr><td style="padding:4px 28px 26px">
    ${p('With you,', 'margin-bottom:4px')}
    <img src="${esc(site)}/assets/images/founder.png" width="120" height="120" alt="" style="display:block;border-radius:12px;margin:10px 0">
    ${p(`<strong style="color:${NAVY}">Tubalcain M.</strong><br><span style="color:${MUTED};font-size:14px">Founder, TrustGap</span>`)}
  </td></tr>
  <tr><td style="background:${BG};padding:18px 28px;font:12px/18px Arial,Helvetica,sans-serif;color:${MUTED}">
    ${footer}<br>TrustGap: payment protection and delivery for WhatsApp, Instagram and Facebook deals in Nigeria.
    <a href="${esc(site)}" style="color:${MUTED}">${esc(site.replace(/^https?:\/\//, ''))}</a></td></tr>
</table></td></tr></table></body></html>`;
}

const storyHtml = () => STORY.map((s) => p(esc(s))).join('');

// ---------------------------------------------------------------- new seller

export function sellerWelcomeEmail(ctx, { firstName, businessName }) {
  const site = ctx.config.siteUrl, first = firstName || 'there';
  const subject = `Welcome to TrustGap, ${first}: a note from our founder`;
  const benefits = [
    ['🤝', 'More buyers say yes', `Buyers don’t have to “pay first and pray”. Their money is held by TrustGap until they have the item, so they can buy from ${businessName || 'you'} with confidence.`],
    ['💰', 'You’re protected too', 'Once a buyer pays, the money is secured for the order before you send anything. You’re paid after delivery and the buyer’s inspection.'],
    ['🚚', 'We handle delivery', 'Book a pickup from your dashboard. Our courier partner collects and delivers, and both of you can track it. No running around.'],
    ['⚖️', 'Clear rules if something goes wrong', 'Both sides agree the rules before paying, and problems are handled fairly, with evidence from both sides.'],
  ];
  const body = `${p(`Hi ${esc(first)},`)}
    ${p(`Welcome to TrustGap${businessName ? `, and welcome to <strong>${esc(businessName)}</strong>` : ''}. Before you create your first payment link, I want to tell you why TrustGap exists.`)}
    ${storyHtml()}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY}">What TrustGap does for you</h2>
    ${bullets(benefits)}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY}">Your first steps</h2>
    ${p('1. Add the bank account you want to be paid into.<br>2. Verify your identity with your NIN.<br>3. Create your first payment link and share it on WhatsApp or Instagram.')}
    ${button(`${site}/seller/dashboard.html`, 'Go to my dashboard')}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY}">Our vision</h2>
    ${p('A Nigeria where buying from someone you met on WhatsApp, Instagram or Facebook feels as safe as buying from a shop down the road, and where honest sellers grow because buyers can finally trust them.')}
    ${p('If you ever need help, just reply to this email. My team and I read every message.')}`;
  const html = layout(ctx, {
    preheader: 'Why I built TrustGap, and how it helps you sell with confidence.',
    heading: `Welcome, ${first} 👋`,
    body,
    footer: 'You’re getting this because you created a TrustGap seller account.',
  });
  const text = [`Hi ${first},`, '', `Welcome to TrustGap${businessName ? `, and welcome to ${businessName}` : ''}. Before you create your first payment link, I want to tell you why TrustGap exists.`, '',
    ...STORY.flatMap((s) => [s, '']), 'What TrustGap does for you:', ...benefits.map(([, t, d]) => `- ${t}: ${d}`), '',
    'Your first steps: add your payout bank account, verify your identity, then create your first payment link.', `${site}/seller/dashboard.html`, '',
    'If you ever need help, just reply to this email.', '', 'With you,', 'Tubalcain M.', 'Founder, TrustGap'].join('\n');
  return { subject, html, text };
}

// ---------------------------------------------------------------- newsletter subscriber

export function newsletterWelcomeEmail(ctx, { firstName, role, optOutUrl }) {
  const site = ctx.config.siteUrl, first = firstName || 'there';
  const subject = `You’re in, ${first}! Welcome to the TrustGap newsletter`;
  const forSeller = role === 'seller' || role === 'both', forBuyer = role === 'buyer' || role === 'both';
  const ctas = [
    ...(forSeller ? [{ title: 'Selling online?', text: 'Create a free seller account and send payment links your buyers trust. You’re paid after delivery, and we handle the delivery.', href: `${site}/seller/signup.html`, label: 'Sell with payment secured' }] : []),
    ...(forBuyer ? [{ title: 'Buying online?', text: 'Before you pay a seller you met online, ask them for a TrustGap payment link. Your money is held until you have the item and have checked it.', href: `${site}/buyers.html`, label: 'How to pay safely' }] : []),
  ];
  const body = `${p(`Hi ${esc(first)},`)}
    ${p('Thank you for joining. Every few weeks we’ll send you the new scam tricks going around, simple ways to buy and sell safely on WhatsApp, Instagram and Facebook, and news from TrustGap.')}
    ${p('First, a quick story about why TrustGap exists.')}
    ${storyHtml()}
    ${ctas.map((c) => `<div style="margin:18px 0;padding:16px 18px;border:1px solid ${LINE};border-radius:12px;background:${BG}">
      ${p(`<strong style="color:${NAVY};font-size:17px">${esc(c.title)}</strong><br>${esc(c.text)}`, 'margin-bottom:10px')}${button(c.href, c.label)}</div>`).join('')}
    ${p(`Not sure about a deal right now? <a href="${esc(site)}/check.html" style="color:#2350B0">Check it in one minute</a> before you pay, or <a href="${esc(site)}/quiz.html" style="color:#2350B0">play Spot the Scam</a> and see how far you can go.`)}`;
  const html = layout(ctx, {
    preheader: 'Scam alerts, safe-trading tips and why I built TrustGap.',
    heading: `Welcome, ${first} 🎉`,
    body,
    footer: `You’re getting this because you joined the TrustGap newsletter. <a href="${esc(optOutUrl)}" style="color:${MUTED}">Stop these emails</a>.`,
  });
  const text = [`Hi ${first},`, '', 'Thank you for joining the TrustGap newsletter: scam alerts, safe-trading tips and TrustGap news.', '',
    ...STORY.flatMap((s) => [s, '']), ...ctas.flatMap((c) => [`${c.title} ${c.text}`, c.href, '']),
    `Check a deal before you pay: ${site}/check.html`, '', 'With you,', 'Tubalcain M.', 'Founder, TrustGap', '', `Stop these emails: ${optOutUrl}`].join('\n');
  return { subject, html, text };
}

// ---------------------------------------------------------------- early-access member

export function earlyAccessWelcomeEmail(ctx, { firstName, role, code, inviteLink, sellerCap, buyerCap, optOutUrl }) {
  const site = ctx.config.siteUrl, first = firstName || 'there';
  const subject = `You’re on the TrustGap early-access list, ${first}`;
  const forSeller = role !== 'buyer', forBuyer = role !== 'seller';
  const rewards = [
    ...(forSeller ? [['🏷️', 'As a seller', `a half-fee deal (50% off the TrustGap fee) for every friend who joins and then uses TrustGap, up to ${sellerCap}.`]] : []),
    ...(forBuyer ? [['🛍️', 'As a buyer', `one more use of your early-access code for every friend who joins and then uses TrustGap, up to ${buyerCap}.`]] : []),
  ];
  const body = `${p(`Hi ${esc(first)},`)}
    ${p('Thank you for joining the TrustGap early-access list. You’re one of the first people to believe in what we’re building, and that means a lot to me. Before we open, I want to tell you why TrustGap exists.')}
    ${storyHtml()}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY}">What early access gets you</h2>
    ${bullets([
      ['🎟️', 'Your early-access code: EARLYGAP', '50% off the TrustGap fee on your first deal. Sellers enter it when creating a link; buyers on step 1 of a seller’s link.'],
      ['📣', 'You hear first', 'We’ll tell you the moment TrustGap opens, and some early members get in before everyone else.'],
    ])}
    <h2 style="margin:22px 0 8px;font:700 18px Arial,Helvetica,sans-serif;color:${NAVY}">Invite friends, earn rewards at launch</h2>
    ${p(`Share your own invite link: <a href="${esc(inviteLink)}" style="color:#2350B0">${esc(inviteLink.replace(/^https?:\/\//, ''))}</a> (code <strong>${esc(code)}</strong>). You get:`)}
    ${bullets(rewards)}
    ${button(`https://wa.me/?text=${encodeURIComponent(`I just joined TrustGap's early access: safer WhatsApp and Instagram deals, where your payment is held until delivery. Join with my link and get 50% off the TrustGap fee on your first deal: ${inviteLink}`)}`, 'Share on WhatsApp')}
    ${p(`While you wait: <a href="${esc(site)}/quiz.html" style="color:#2350B0">play Spot the Scam</a>, or <a href="${esc(site)}/check.html" style="color:#2350B0">check a deal</a> before you pay anyone online.`)}
    ${p('If you have a question, or a story of your own about buying or selling online, just reply to this email. I read every message.')}`;
  const html = layout(ctx, {
    preheader: 'Why I built TrustGap, your early-access code and your invite link.',
    heading: `Welcome to early access, ${first} 🚀`,
    body,
    footer: `You’re getting this because you joined the TrustGap early-access list.${optOutUrl ? ` <a href="${esc(optOutUrl)}" style="color:${MUTED}">Stop these emails</a>.` : ''}`,
  });
  const text = [`Hi ${first},`, '', 'Thank you for joining the TrustGap early-access list. Before we open, I want to tell you why TrustGap exists.', '',
    ...STORY.flatMap((s) => [s, '']), 'Your early-access code: EARLYGAP (50% off the TrustGap fee on your first deal).', '',
    `Invite friends with your link: ${inviteLink}`, ...rewards.map(([, t, d]) => `- ${t}: ${d}`), '',
    'If you have a question, just reply to this email.', '', 'With you,', 'Tubalcain M.', 'Founder, TrustGap',
    ...(optOutUrl ? ['', `Stop these emails: ${optOutUrl}`] : [])].join('\n');
  return { subject, html, text };
}
