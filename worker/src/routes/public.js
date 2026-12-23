import { publicReceipt, receiptForBuyer, saveBuyerReceipt } from '../core/receipts.js';
import { publicProfile } from '../core/profiles.js';
import { requireHuman, requireHumanForChat, humanCheckOn } from '../lib/human.js';
import { servePhoto } from '../core/seller-photos.js';
import { photoBytes } from '../lib/photo-store.js';
import { findReferrer, refCode } from '../core/referrals.js';
import { buyerInviter, buyerProgramOn, buyerInviteView } from '../core/buyer-referrals.js';
import { recordMet, topMet } from '../core/checkstats.js';
import { first, all } from '../lib/db.js';
import { ensureSchema } from '../lib/migrate.js';
import { redirect, html, UserError, notFound } from '../lib/http.js';
import { formatNaira, buyerPart } from '../lib/money.js';
import { STATES } from '../lib/states.js';
import { verifyLink } from '../lib/crypto.js';
import { CONSENTS } from '../lib/terms.js';
import { createContext } from '../context.js';
import { authenticate, COMPANY_TYPES } from '../core/sellers.js';
import { isDebtRef, confirmDebtPayment } from '../core/debts.js';
import { RULES } from '../lib/terms.js';
import { deliveryEstimate } from '../lib/eta.js';
import { CONDITIONS, EXPIRY_OPTIONS, BUYER_DISPUTE_CATEGORIES, getDeal, getSeller, caseRef, caseUpdateBy, iso, INSPECTION_OPTIONS, releaseView } from '../core/common.js';
import { refreshDeal, publicDealView, dealPhotos } from '../core/deals.js';
import {
  startCheckout,
  placeOrder,
  retryPayment,
  confirmPayment,
  revealPin,
  courierGivesCode,
  revealCourierCode,
  openDispute,
  evidenceUrls,
  PHOTO_REQUIRED,
  MAX_DISPUTE_PHOTOS,
  releaseToSeller,
  DELIVERY_LABELS,
  settleTransfer,
  syncCourierStatus,
} from '../core/orders.js';
import { activeReturn, returnView, syncReturnStatus } from '../core/returns.js';
import { issueStamp } from '../lib/evidence.js';
import { forwardLead } from '../core/leads.js';
import { hit } from '../lib/limits.js';
import { addStatement, openCase, caseView } from '../core/statements.js';
import { openTransferAccount, latestAccount, accountView, reviewList } from '../core/transfers.js';
import { bannersFor, readOptOut, optOut, firstName } from '../core/announcements.js';
import { subscribe } from '../core/newsletter.js';
import { escrowPayWebhook } from '../core/escrowpay.js';
import { askAssistant } from '../assistant/assistant.js';
import { googleReviews } from '../core/reviews.js';
import { inviteInfo } from '../core/early-access.js';
import { createRequest, buyerRequestView, cancelRequest, publicRequestView } from '../core/requests.js';
import { shieldSvg } from '../lib/brand.js';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function loadDeal(ctx, token) {
  const deal = await first(ctx.env, 'SELECT * FROM deals WHERE token = ?', token);
  if (!deal) throw notFound('Link not found. Check the link with the seller.');
  return refreshDeal(ctx, deal);
}

async function loadOrderByBuyerToken(ctx, token) {
  const order = await first(ctx.env, 'SELECT * FROM orders WHERE buyer_token = ?', token);
  if (!order) throw notFound('Order not found.');
  return order;
}

export function publicRoutes(r) {
  // Also reports whether the database is connected and has all its tables, so setup problems
  // (missing D1 binding, tables that could not be created) show up here, not as login errors.
  // Public: only whether the service is up. The details (database, settings, risky settings) are for
  // the admin: GET /api/admin/health.
  r.get('/api/health', async ({ ctx, request }) => {
    const h = await healthReport(ctx);
    // Details in test mode (to help setup) or for the logged-in admin; otherwise only ok or not.
    if (ctx.env.TEST_MODE !== 'false' || (await adminRequest(ctx, request))) return h;
    return { ok: h.ok, ...(h.ok ? {} : { message: 'Something needs attention. Log in to the admin pages and open Orders to see what.' }) };
  });

  // Sign-up with an invite link: whose invite it is, and what the new seller gets.
  r.get('/api/referral/:code', async ({ ctx, params }) => {
    const s = ctx.config.referrals.on ? await findReferrer(ctx, params.code) : null;
    if (s) return { valid: true, business_name: s.business_name, welcome_deals: ctx.config.referrals.welcomeDeals };
    const b = ctx.config.referrals.on ? await buyerInviter(ctx, params.code) : null; // a buyer's code
    return b ? { valid: true, business_name: b.name, by_buyer: true, welcome_deals: ctx.config.referrals.welcomeDeals } : { valid: false };
  });

  // Deal safety check: count a character met (after a risky result), and this week's most-met.
  r.post('/api/check/met', ({ ctx, body }) => recordMet(ctx, body.villain));
  // The newsletter pop-up on the "Is it safe?" pages.
  r.post('/api/newsletter', async ({ ctx, request, body }) => {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await hit(ctx, `newsletter:${ip}`, 5, 3600))) throw new UserError('Too many tries. Please wait a little and try again.', 429);
    return subscribe(ctx, body);
  });
  r.get('/api/check/top', ({ ctx }) => topMet(ctx));

  r.get('/api/config', async ({ ctx }) => ({
    test_mode: ctx.config.testMode,
    // Which test bank accounts to suggest, only while testing (no provider names otherwise).
    test_accounts: ctx.config.testMode && ctx.payments.name === 'mock' ? 'simulator'
      : ctx.payments.name === 'flutterwave' && ctx.payments.isTest ? 'flutterwave'
        : ctx.payments.name === 'escrowpay' && ctx.payments.isTest ? 'escrowpay' : null,
    fee: ctx.config.fee,
    processing: ctx.config.processing,
    max_deal: ctx.config.maxDealKobo,
    min_price_delivery_multiple: ctx.config.minPriceDeliveryMultiple,
    inspection_hours: ctx.config.inspectionHours,
    inspection_options: INSPECTION_OPTIONS,
    states: STATES,
    conditions: CONDITIONS,
    expiry_options: EXPIRY_OPTIONS,
    dispute_categories: BUYER_DISPUTE_CATEGORIES,
    dispute_photo_required: PHOTO_REQUIRED,
    max_dispute_photos: MAX_DISPUTE_PHOTOS,
    consents: CONSENTS,
    require_seller_id: ctx.config.requireSellerId,
    pay_by_transfer: ctx.config.payByTransfer,
    card_payments: ctx.config.cardPayments,
    assistant: ctx.config.assistant.enabled,
    // Cloudflare Turnstile's public site key, once the check is on (lib/human.js).
    turnstile_site_key: humanCheckOn(ctx) ? ctx.config.turnstile.siteKey : null,
    // Checkout step 2 asks for a NIN or BVN with date of birth, once per phone number.
    buyer_verification: ctx.config.buyerVerification,
    // A buyer can start a deal and send the seller a request link (BUYER_REQUESTS).
    buyer_requests: ctx.config.buyerRequests,
    seller_photos: ctx.config.sellerPhotos,
    status_receipts: ctx.config.statusReceipts,
    trust_profiles: ctx.config.trustProfiles,
    buyer_receipts: ctx.config.buyerReceipts,
    seller_types: ['individual', 'business'],
    company_types: COMPANY_TYPES,
    transfer_minutes: ctx.config.transferMinutes,
    review_url: ctx.config.googleReviews.reviewUrl,
  }));

  // Google rating and recent reviews for the home page (see core/reviews.js).
  r.get('/api/reviews', ({ ctx }) => googleReviews(ctx));

  // An early-access invite: who invited (first name) and how many friends joined with it.
  r.get('/api/early-access/:code', ({ ctx, params }) => inviteInfo(ctx, params.code));

  r.get('/api/banks', async ({ ctx }) => ({ banks: await ctx.payments.listBanks() }));

  // Survey and early-access answers, forwarded to the Google Sheet (core/leads.js).
  r.post('/api/leads', ({ ctx, body }) => forwardLead(ctx, body));

  // ---------------------------------------------------------------- buyer: the two-step link

  // The assistant (chat bubble). On a payment link it also gets that deal's numbers (never seller text).
  r.post('/api/assistant', async ({ ctx, body, request }) => {
    const humanPass = await requireHumanForChat(ctx, request, body);
    let dealView = null;
    if (body.page === 'deal' && /^[\w-]{8,80}$/.test(String(body.deal || ''))) {
      try { dealView = await publicDealView(ctx, await loadDeal(ctx, body.deal)); } catch { /* unknown link: answer without it */ }
    }
    const out = await askAssistant(ctx, body, { dealView });
    return humanPass ? { ...out, human_pass: humanPass } : out;
  });

  // Buyer-started deals (core/requests.js).
  r.post('/api/requests', async ({ ctx, body, request }) => { await requireHuman(ctx, request, body); return createRequest(ctx, body); });
  r.get('/api/requests/mine/:key', ({ ctx, params }) => buyerRequestView(ctx, params.key));
  r.post('/api/requests/mine/:key/cancel', ({ ctx, params }) => cancelRequest(ctx, params.key));
  r.get('/api/requests/:token', ({ ctx, params }) => publicRequestView(ctx, params.token));

  r.get('/api/deals/:token', async ({ ctx, params }) => {
    const deal = await loadDeal(ctx, params.token);
    return { deal: await publicDealView(ctx, deal), rules: RULES(deal) };
  });

  // Dispute evidence photos: private, served only through a signed link that expires.
  r.get('/api/evidence/:token', async ({ ctx, params }) => {
    // dp<id>: a dispute photo; xp<id>: a seller's dispatch photo (taken before the courier was booked).
    const m = (await verifyLink(ctx.config.appSecret, params.token, ctx.now()))?.match(/^(dp|xp)(\d+)$/);
    const photo = m && (await first(ctx.env, `SELECT mime, data, sha256, in_r2 FROM ${m[1] === 'xp' ? 'dispatch_photos' : 'dispute_photos'} WHERE id = ?`, Number(m[2])));
    const bytes = await photoBytes(ctx.env, photo);
    if (!bytes) throw notFound('This photo link has expired. Reload the page to see it again.');
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'" },
    });
  });

  // A Status receipt's check page (receipt.html): what really happened, nothing about the buyer.
  r.get('/api/receipts/:code', ({ ctx, params }) => publicReceipt(ctx, params.code));
  // A seller's trust profile (TRUST_PROFILES).
  r.get('/api/profiles/:handle', ({ ctx, params }) => publicProfile(ctx, params.handle));

  // A seller's approved profile photo or logo.
  r.get('/api/sellers/photos/:id', async ({ ctx, params }) => {
    const photo = await servePhoto(ctx, params.id);
    const bytes = await photoBytes(ctx.env, photo);
    if (!bytes) throw notFound('Photo not found.');
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=86400', 'Content-Security-Policy': "default-src 'none'" },
    });
  });

  // The item photos. Kept after the link is paid: they are part of what the buyer agreed to.
  r.get('/api/deals/:token/photos/:n', async ({ ctx, params }) => {
    const deal = await first(ctx.env, 'SELECT id FROM deals WHERE token = ?', params.token);
    const photo = deal && (await first(ctx.env, 'SELECT mime, data, sha256, in_r2 FROM deal_photos WHERE deal_id = ? AND position = ?', deal.id, Number(params.n)));
    const bytes = await photoBytes(ctx.env, photo);
    if (!bytes) throw notFound('Photo not found.');
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'" },
    });
  });

  // Step 1 → 2. Applying a code on its own (to see the new total) doesn't need the acknowledgement;
  // only a checkout made after the buyer accepts the change-of-mind pop-up can be paid.
  r.post('/api/deals/:token/accept', async ({ ctx, params, body }) =>
    startCheckout(ctx, await loadDeal(ctx, params.token), body.promo_code, { acknowledged: body.penalty_acknowledged === true, termsAccepted: body.terms_accepted === true }));

  r.post('/api/deals/:token/pay', async ({ ctx, params, body, request }) => {
    const deal = await loadDeal(ctx, params.token);
    if (deal.status !== 'open') throw new UserError('This link is no longer available.', 410);
    await requireHuman(ctx, request, body);
    const { order, payment_url } = await placeOrder(ctx, { deal, input: body });
    return { payment_url, track_token: order.buyer_token };
  });

  // Flutterwave (or the simulated checkout) sends the buyer back here after paying.
  r.get('/api/payments/callback', async ({ ctx, url }) => {
    const txRef = url.searchParams.get('tx_ref') || '';
    if (isDebtRef(txRef)) {
      const debt = await confirmDebtPayment(ctx, txRef);
      return redirect(`${ctx.config.siteUrl}/seller/dashboard.html?debt=${debt?.status === 'paid' ? 'paid' : 'not-paid'}`);
    }
    const order = await confirmPayment(ctx, txRef, 'buyer');
    if (!order) return redirect(`${ctx.config.siteUrl}/?error=payment-not-found`);
    return redirect(`${ctx.config.siteUrl}/track.html?t=${order.buyer_token}`);
  });

  r.post('/webhooks/flutterwave', async ({ ctx, request, body }) => {
    const hint = await ctx.payments.parseWebhook(request, body);
    if (!hint) return new Response('unauthorized', { status: 401 });
    if (hint.kind === 'transfer') await settleTransfer(ctx, hint);
    else if (isDebtRef(hint.txRef)) await confirmDebtPayment(ctx, hint.txRef);
    else await confirmPayment(ctx, hint.txRef, 'webhook');
    return new Response('ok');
  });

  // EscrowPay (PAYMENT_PROVIDER = escrowpay): signed, recorded once, re-checked with EscrowPay's API.
  r.post('/webhooks/escrowpay', ({ ctx, request, raw }) => escrowPayWebhook(ctx, request, raw || ''));

  // Fez parcel status changes. Only a hint: the status is re-read from Fez before anything changes.
  r.post('/webhooks/fez', async ({ ctx, request, body }) => {
    const hint = await ctx.logistics.parseWebhook(request, body);
    if (!hint) return new Response('ignored', { status: 200 });
    if (!hint.signatureValid) console.warn('Fez webhook signature did not verify; re-checking status with Fez anyway', hint.deliveryRef);
    const order = await first(ctx.env, 'SELECT * FROM orders WHERE delivery_ref = ?', hint.deliveryRef);
    if (order) await syncCourierStatus(ctx, order);
    const ret = order ? null : await first(ctx.env, "SELECT * FROM returns WHERE kind = 'pickup' AND delivery_ref = ?", hint.deliveryRef);
    if (ret) await syncReturnStatus(ctx, ret);
    return new Response('ok');
  });

  // Simulated hosted checkout (test mode only). In live mode this is Flutterwave's page.
  r.get('/mock/pay/:txRef', async ({ ctx, params }) => {
    if (ctx.payments.name !== 'mock' || !ctx.config.testMode) throw notFound();
    const tx = await first(ctx.env, 'SELECT * FROM mock_transactions WHERE tx_ref = ?', params.txRef);
    if (!tx) throw notFound('Unknown test payment.');
    return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test checkout</title><style>body{font:16px system-ui,sans-serif;background:#F4F7FC;margin:0;padding:24px;color:#0B1B3D}
.card{max-width:420px;margin:40px auto;background:#fff;border:1px solid #dfe5e2;border-radius:12px;padding:24px;text-align:center}
button{display:block;width:100%;margin:10px 0;padding:14px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:#0B1B3D;color:#F4F7FC}
button.alt{background:#fff;color:#0B1B3D;box-shadow:inset 0 0 0 1.5px #0B1B3D}.tag{display:inline-block;background:#fff4dd;color:#9a5b00;border-radius:99px;padding:2px 10px;font-size:13px;font-weight:600}</style></head>
<body><div class="card"><span class="tag">Simulated payment page</span><h1>Pay ${escapeHtml(formatNaira(tx.amount))}</h1>
<p>In live mode this is Flutterwave's checkout (card, bank transfer, USSD).</p>
<form method="post"><button name="result" value="successful">Simulate successful payment</button>
<button class="alt" name="result" value="failed">Simulate failed payment</button></form></div></body></html>`);
  });

  r.post('/mock/pay/:txRef', async ({ ctx, params, body }) => {
    if (ctx.payments.name !== 'mock' || !ctx.config.testMode) throw notFound();
    await ctx.payments.setMockStatus(params.txRef, body.result === 'successful' ? 'successful' : 'failed');
    return redirect(`${ctx.config.apiUrl}/api/payments/callback?tx_ref=${encodeURIComponent(params.txRef)}`);
  });

  r.get('/mock/transfer/:txRef', async ({ ctx, params }) => {
    if (ctx.payments.name !== 'mock' || !ctx.config.testMode) throw notFound();
    const a = await first(ctx.env, 'SELECT * FROM transfer_accounts WHERE tx_ref = ?', params.txRef);
    if (!a) throw notFound('Unknown test account.');
    const naira = a.amount / 100;
    return html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test bank</title><style>body{font:16px system-ui,sans-serif;background:#F4F7FC;margin:0;padding:24px;color:#0B1B3D}
.card{max-width:420px;margin:40px auto;background:#fff;border:1px solid #dfe5e2;border-radius:12px;padding:24px;text-align:center}
button{display:block;width:100%;margin:10px 0;padding:14px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:#0B1B3D;color:#F4F7FC}
button.alt{background:#fff;color:#0B1B3D;box-shadow:inset 0 0 0 1.5px #0B1B3D}.tag{display:inline-block;background:#fff4dd;color:#9a5b00;border-radius:99px;padding:2px 10px;font-size:13px;font-weight:600}</style></head>
<body><div class="card"><span class="tag">Simulated bank app</span><h1>Send to ${escapeHtml(a.account_number)}</h1>
<p>${escapeHtml(a.bank_name)} · ${escapeHtml(a.account_name)}</p>
<form method="post"><button name="amount" value="${naira}">Send the right amount (${escapeHtml(formatNaira(a.amount))})</button>
<button class="alt" name="amount" value="${Math.max(100, naira - 1000)}">Send ₦1,000 too little</button>
<button class="alt" name="amount" value="${naira + 500}">Send ₦500 too much</button></form></div></body></html>`);
  });

  r.post('/mock/transfer/:txRef', async ({ ctx, params, body }) => {
    if (ctx.payments.name !== 'mock' || !ctx.config.testMode) throw notFound();
    const a = await first(ctx.env, 'SELECT * FROM transfer_accounts WHERE tx_ref = ?', params.txRef);
    if (!a) throw notFound('Unknown test account.');
    await ctx.payments.setMockTransfer(params.txRef, Math.round(Number(body.amount) * 100) || a.amount);
    // In live mode Flutterwave's webhook does this.
    const order = await confirmPayment(ctx, params.txRef, 'webhook');
    return redirect(`${ctx.config.siteUrl}/track.html?t=${order.buyer_token}`);
  });

  // Stop TrustGap news and offers (the link in every marketing SMS and email). A button, not the
  // link itself, does it, so a link preview or a scanner never opts someone out by accident.
  const optOutPage = (site, title, text, button = '') => html(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)} · TrustGap</title><style>body{font:16px system-ui,sans-serif;background:#F4F7FC;margin:0;padding:24px;color:#0B1B3D}
.card{max-width:420px;margin:40px auto;background:#fff;border:1px solid #DCE3EF;border-radius:12px;padding:24px;text-align:center}
button{display:block;width:100%;margin:16px 0 0;padding:14px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:#0B1B3D;color:#F4F7FC}
a{color:#2350B0}.mark{display:flex;align-items:center;justify-content:center;gap:8px;font-weight:700;font-size:20px}.mark span{font-weight:400}</style></head><body><div class="card"><p class="mark">${shieldSvg(30)}<b>Trust<span>Gap</span></b></p><h1>${escapeHtml(title)}</h1><p>${text}</p>${button}
<p><a href="${escapeHtml(site)}">TrustGap</a></p></div></body></html>`);
  r.get('/u/:token', async ({ ctx, params }) => {
    if (!(await readOptOut(ctx, params.token))) return optOutPage(ctx.config.siteUrl, 'Link not recognised', 'This link isn’t valid. Copy the whole link from the message.');
    return optOutPage(ctx.config.siteUrl, 'Stop TrustGap news and offers?', 'You’ll still get messages about your own deals, payments and deliveries.',
      '<form method="post"><button>Yes, stop news and offers</button></form>');
  });
  r.post('/u/:token', async ({ ctx, params }) => {
    const who = await readOptOut(ctx, params.token);
    if (!who) return optOutPage(ctx.config.siteUrl, 'Link not recognised', 'This link isn’t valid. Copy the whole link from the message.');
    const kind = await optOut(ctx, who);
    return optOutPage(ctx.config.siteUrl, 'Done', kind === 'subscriber' ? 'You’ve left the TrustGap newsletter. You won’t get our news or tips any more.'
      : `You won’t get TrustGap news or offers any more.${kind === 'seller' ? ' You can turn them back on in your seller Settings.' : ''} Messages about your own deals still come.`);
  });

  // ---------------------------------------------------------------- buyer: private tracking page

  r.get('/api/track/:token', async ({ ctx, params }) => {
    const o = await loadOrderByBuyerToken(ctx, params.token);
    const deal = await getDeal(ctx, o.deal_id);
    const seller = await getSeller(ctx, o.seller_id);
    const dispute = await first(ctx.env, 'SELECT * FROM disputes WHERE order_id = ? ORDER BY id DESC', o.id);
    const events = await all(ctx.env, 'SELECT type, actor, created_at FROM order_events WHERE order_id = ? ORDER BY id', o.id);
    const dealNow = await refreshDeal(ctx, deal);
    const canReport = ['paid', 'shipping'].includes(o.status) || (o.status === 'delivered' && new Date(o.inspection_ends_at) > ctx.now());
    return {
      order: {
        ref: o.ref,
        status: o.status,
        amount: o.amount,
        item_title: deal.item_title,
        quantity: deal.quantity,
        item_condition: deal.item_condition,
        inspection_hours: deal.inspection_hours,
        eta: deliveryEstimate(ctx.config, ctx.now(), deal, o),
        photos: await dealPhotos(ctx, deal),
        seller_name: seller.business_name,
        // So a happy buyer who also sells can join with this seller's invite (50% off their first deals).
        seller_invite: ctx.config.referrals.on && o.status === 'completed' ? await refCode(ctx, seller) : null,
        seller_invite_deals: ctx.config.referrals.welcomeDeals,
        // The buyer's own invite code and rewards (buyer referrals, after the EARLYGAP offer ends).
        buyer_invite: buyerProgramOn(ctx) && o.status === 'completed' ? await buyerInviteView(ctx, o.buyer_phone, o.buyer_name) : null,
        paid_at: o.paid_at,
        seller_phone: seller.phone,
        delivery_state: o.delivery_state,
        delivery_address: o.delivery_address,
        courier_status: o.courier_status,
        delivery_status: o.delivery_status,
        delivery_label: DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
        // Your own riders: TrustGap's PIN. Fez: Fez texts its own code at dispatch; shown here once read.
        code_by_courier: courierGivesCode(ctx, o.courier),
        pin: ['paid', 'shipping'].includes(o.status) && !courierGivesCode(ctx, o.courier) ? await revealPin(ctx, o) : null,
        courier_code: o.status === 'shipping' && courierGivesCode(ctx, o.courier) ? await revealCourierCode(ctx, o) : null,
        ship_by: o.ship_by,
        delivered_at: o.delivered_at,
        dispatched: Boolean(o.dispatched_at),
        inspection_ends_at: o.inspection_ends_at,
        release: releaseView(o, { dispute, activeReturn: await activeReturn(ctx, o.id) }),
        refund_account: `${o.refund_bank_name} ••••${o.refund_account_last4}`,
        price: {
          item: deal.item_price,
          delivery: buyerPart(deal.delivery_payer, o.delivery_fee),
          platform_fee: buyerPart(deal.fee_payer, o.platform_fee + o.promo_discount) - o.promo_discount,
          promo_discount: o.promo_discount,
          processing_fee: buyerPart(deal.fee_payer, o.processing_fee),
          total: o.amount,
        },
        terms_hash: o.terms_hash,
        terms_accepted_at: o.terms_accepted_at,
        rules: JSON.parse(o.terms_json).rules,
        can_retry_payment: ['awaiting_payment', 'cancelled'].includes(o.status) && dealNow.status === 'open' && !o.payment_review,
        pay_method: o.pay_method,
        can_pay_by_transfer: ctx.config.payByTransfer,
        can_pay_by_card: ctx.config.cardPayments,
        transfer: ['awaiting_payment', 'cancelled'].includes(o.status) && dealNow.status === 'open' && !o.payment_review
          ? accountView(ctx, await latestAccount(ctx, o.id)) : null,
        // A payment that didn't fit, waiting for a person (amounts only).
        payment_review: reviewList(o).map((r) => ({ reason: r.reason, got: r.got, expected: r.expected, at: r.at })),
        can_confirm: o.status === 'delivered',
        can_report: canReport,
      },
      // "I bought safely with TrustGap" (BUYER_RECEIPTS), once the order is completed.
      receipt: await receiptForBuyer(ctx, o, deal),
      return: await returnView(ctx, await activeReturn(ctx, o.id)),
      announcements: await bannersFor(ctx, 'buyers', { optedIn: Boolean(o.buyer_marketing_opt_in_at), person: { first_name: firstName(o.buyer_name) } }),
      case: await caseView(ctx, await openCase(ctx, o.id), { viewer: 'buyer' }),
      dispute: dispute && {
        // Only the buyer's own photos (a later report can be the seller's, about the returned item).
        photos: dispute.opened_by === 'buyer' ? await evidenceUrls(ctx, dispute.id) : [],
        opened_by: dispute.opened_by,
        status: dispute.status,
        category: dispute.category,
        resolution_note: dispute.resolution_note,
        buyer_refund: dispute.buyer_refund,
        created_at: dispute.created_at,
        case_ref: caseRef(o, dispute),
        update_by: iso(caseUpdateBy(dispute)),
      },
      events,
    };
  });

  r.post('/api/track/:token/retry', async ({ ctx, params }) => retryPayment(ctx, await loadOrderByBuyerToken(ctx, params.token)));
  // Pay by bank transfer: the current account number, or a new one once it has expired.
  r.post('/api/track/:token/transfer-account', async ({ ctx, params }) => {
    const order = await loadOrderByBuyerToken(ctx, params.token);
    if (!(await hit(ctx, `transfer-account:${order.id}`, 10, 3600))) throw new UserError('Too many requests. Wait a little and try again.', 429);
    return { transfer: accountView(ctx, await openTransferAccount(ctx, order)) };
  });
  // "I've sent the money": ask the payment provider now about every open account number for this
  // order, in case its notice hasn't arrived yet. Only the provider's answer moves the order.
  r.post('/api/track/:token/check-payment', async ({ ctx, params }) => {
    const order = await loadOrderByBuyerToken(ctx, params.token);
    if (!(await hit(ctx, `check-payment:${order.id}`, 20, 3600))) throw new UserError('Please wait a minute and try again.', 429);
    let status = order.status;
    for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE order_id = ? AND status = 'open' ORDER BY id DESC LIMIT 6", order.id)) {
      status = (await confirmPayment(ctx, a.tx_ref, 'buyer'))?.status || status;
    }
    return { status };
  });

  r.post('/api/track/:token/receipt', async ({ ctx, params, body }) => saveBuyerReceipt(ctx, await loadOrderByBuyerToken(ctx, params.token), body));
  r.post('/api/track/:token/accept', async ({ ctx, params }) => {
    await releaseToSeller(ctx, await loadOrderByBuyerToken(ctx, params.token), 'buyer_confirmed');
    return { ok: true };
  });

  // Opens the in-page camera: a stamp for this order to burn into the photos (lib/evidence.js).
  r.get('/api/track/:token/photo-stamp', async ({ ctx, params }) => ({ stamp: await issueStamp(ctx, await loadOrderByBuyerToken(ctx, params.token)) }));
  r.post('/api/track/:token/dispute', async ({ ctx, params, body }) => {
    const order = await loadOrderByBuyerToken(ctx, params.token);
    // Someone (e.g. the rider) already opened a case: the buyer's report becomes their side of it.
    if (order.status === 'disputed' && (await openCase(ctx, order.id))) {
      await addStatement(ctx, order, { party: 'buyer', body: body.description, photos: body.photos, parcel: body.parcel });
      return { ok: true, added_to_case: true };
    }
    if (!BUYER_DISPUTE_CATEGORIES[body.category]) throw new UserError('Choose what went wrong.');
    await openDispute(ctx, order, { by: 'buyer', category: body.category, description: body.description, photos: body.photos, parcel: body.parcel });
    return { ok: true };
  });
  r.post('/api/track/:token/statement', async ({ ctx, params, body }) => {
    await addStatement(ctx, await loadOrderByBuyerToken(ctx, params.token), { party: 'buyer', body: body.body, photos: body.photos, parcel: body.parcel });
    return { ok: true };
  });
}

// Database and settings check (shown to the admin; the public /api/health gives only ok or not).
export async function healthReport(ctx) {
    const expected = ['sellers', 'sessions', 'otps', 'deals', 'checkouts', 'orders', 'order_events', 'disputes', 'ledger', 'outbox', 'mock_transactions', 'meta', 'deal_photos', 'dispute_photos'];
    if (!ctx.env.DB) return { ok: false, database: 'No D1 binding called DB. Add it under Settings → Bindings.' };
    try {
      await ensureSchema(ctx.env);
      const tables = (await all(ctx.env, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((t) => t.name);
      const missing = expected.filter((t) => !tables.includes(t));
      if (missing.length) return { ok: false, database: `Tables missing: ${missing.join(', ')}. The Worker could not create them. Check Logs.` };
      const columns = (await all(ctx.env, 'PRAGMA table_info(deals)')).map((c) => c.name);
      if (!columns.includes('processing_fee')) return { ok: false, database: 'Database update 0002 not applied. Check Logs.' };
      if (!columns.includes('photo_count')) return { ok: false, database: 'Database update 0005 (item photos) not applied. Check Logs.' };
      // The settings every other page needs: payment, identity and courier connections.
      try {
        const c = createContext(ctx.env);
        if (c.payments.blocked) return { ok: false, database: 'connected', settings: `Payments: ${c.payments.blocked}` };
      } catch (err) {
        return { ok: false, database: 'connected', settings: err.message };
      }
      return { ok: true, database: 'connected', settings: 'ok' };
    } catch (err) {
      return { ok: false, database: `Database error: ${err.message}` };
    }
  }

async function adminRequest(ctx, request) {
  try {
    return Boolean((await authenticate(ctx, request))?.is_admin);
  } catch {
    return false;
  }
}
