import { receiptForSeller, saveReceipt, setBuyerPhotoOk } from '../core/receipts.js';
import { profileView, setHandle } from '../core/profiles.js';
import { requireHuman } from '../lib/human.js';
import { sellerPhotoView, uploadSellerPhoto, removeSellerPhoto } from '../core/seller-photos.js';
import { bannersFor, firstName } from '../core/announcements.js';
import { sellerInbox, markSeen } from '../core/inbox.js';
import { referralView, freeDealsLeft } from '../core/referrals.js';
import { deliveryEstimate } from '../lib/eta.js';
import { first, all, update } from '../lib/db.js';
import { UserError, notFound } from '../lib/http.js';
import { getSeller, payUrl, HELD_STATUSES, iso, caseRef, caseUpdateBy, releaseView } from '../core/common.js';
import { escrowPayBankCode } from '../providers/payments/escrowpay.js';
import { listTemplates, getTemplate, saveTemplate, deleteTemplate } from '../core/templates.js';
import { signup, requestLogin, verifyCode, authenticate, logout, sellerView, setPayoutAccount, verifyIdentity } from '../core/sellers.js';
import { createDeal, previewDeal, cancelDeal, refreshDeal, priceBreakdown, dealPhotos, sellerHistoryFor } from '../core/deals.js';
import { badgeFor } from '../core/badge.js';
import { bookPickup, dispatchPhotoDetails, MAX_DISPATCH_PHOTOS, DELIVERY_LABELS } from '../core/orders.js';
import { activeReturn, isOpenReturn, returnView, receiveReturn, reportReturnProblem } from '../core/returns.js';
import { issueStamp } from '../lib/evidence.js';
import { addStatement, openCase, caseView } from '../core/statements.js';
import { startDebtPayment, checkDebtPayment } from '../core/debts.js';
import { requestToFill, requestFormView } from '../core/requests.js';

export async function requireSeller(ctx, request) {
  const session = await authenticate(ctx, request);
  if (!session?.seller_id) throw new UserError('Please log in.', 401);
  const seller = await getSeller(ctx, session.seller_id);
  if (!seller) throw new UserError('Please log in.', 401);
  return { session, seller };
}

const dealView = (ctx, d) => ({
  id: d.id,
  status: d.status,
  link: payUrl(ctx, d),
  item_title: d.item_title,
  item_description: d.item_description,
  item_condition: d.item_condition,
  quantity: d.quantity,
  pickup_address: d.pickup_address,
  pickup_state: d.pickup_state,
  delivery_address: d.delivery_address,
  delivery_landmark: d.delivery_landmark,
  delivery_state: d.delivery_state,
  weight_kg: d.weight_kg,
  fragile: Boolean(d.fragile),
  delivery_payer: d.delivery_payer,
  fee_payer: d.fee_payer,
  delivery_days: d.delivery_days,
  inspection_hours: d.inspection_hours,
  expires_hours: Math.round((new Date(d.expires_at) - new Date(d.created_at)) / 3_600_000),
  template_id: d.template_id || null,
  from_request: Boolean(d.request_id),
  expires_at: d.expires_at,
  created_at: d.created_at,
  price: priceBreakdown(d),
  promo_code: d.promo_code || null,
});

export function sellerRoutes(r) {
  r.post('/api/auth/signup', async ({ ctx, body, request }) => { await requireHuman(ctx, request, body); return signup(ctx, body); });
  r.post('/api/auth/login', async ({ ctx, body, request }) => { await requireHuman(ctx, request, body); return requestLogin(ctx, body); });
  r.post('/api/auth/verify', ({ ctx, body, request }) => verifyCode(ctx, { ...body, user_agent: request.headers.get('User-Agent') || '' }));
  r.post('/api/auth/logout', async ({ ctx, request }) => {
    await logout(ctx, await authenticate(ctx, request));
    return { ok: true };
  });

  // The bell: notifications, the unread count and the banner to show; and marking them read.
  r.get('/api/seller/notifications', async ({ ctx, request }) => sellerInbox(ctx, (await requireSeller(ctx, request)).seller));
  r.post('/api/seller/notifications/seen', async ({ ctx, request, body }) => markSeen(ctx, (await requireSeller(ctx, request)).seller, body.up_to));
  r.get('/api/seller/announcements', async ({ ctx, request }) => {
    const { seller } = await requireSeller(ctx, request);
    return { announcements: await bannersFor(ctx, 'sellers', { optedIn: Boolean(seller.marketing_opt_in_at), person: { first_name: firstName(seller.full_name), business_name: seller.business_name } }) };
  });
  r.get('/api/seller/me', async ({ ctx, request }) => {
    const { seller } = await requireSeller(ctx, request);
    // With EscrowPay: a payout bank saved under a code EscrowPay doesn't list (and can't translate).
    const outdated = ctx.payments.name === 'escrowpay' && seller.payout_verified_at
      && !escrowPayBankCode(seller.payout_bank_code, await ctx.payments.listBanks());
    return { seller: { ...sellerView(seller, ctx.config), free_deals: await freeDealsLeft(ctx, seller.id), payout_bank_outdated: Boolean(outdated) } };
  });

  // A buyer's request the seller is about to fill in (the new-link form, pre-filled).
  r.get('/api/seller/requests/:token', async ({ ctx, request, params }) =>
    ({ request: requestFormView(await requestToFill(ctx, (await requireSeller(ctx, request)).seller, params.token)) }));

  r.post('/api/seller/payout', async ({ ctx, request, body }) => ({
    seller: await setPayoutAccount(ctx, (await requireSeller(ctx, request)).seller, body),
  }));

  r.post('/api/seller/identity', async ({ ctx, request, body }) => ({
    seller: await verifyIdentity(ctx, (await requireSeller(ctx, request)).seller, body),
  }));

  // Profile photo or logo (SELLER_PHOTOS): checked by the team before buyers see it.
  r.get('/api/seller/photo', async ({ ctx, request }) => sellerPhotoView(ctx, (await requireSeller(ctx, request)).seller));
  r.post('/api/seller/photo', async ({ ctx, request, body }) => uploadSellerPhoto(ctx, (await requireSeller(ctx, request)).seller, body));
  r.post('/api/seller/photo/remove', async ({ ctx, request }) => removeSellerPhoto(ctx, (await requireSeller(ctx, request)).seller));
  // Trust profile (TRUST_PROFILES): the seller's public page at trustgap.co/s/<handle>.
  r.get('/api/seller/profile', async ({ ctx, request }) => ({ profile: profileView(ctx, (await requireSeller(ctx, request)).seller) }));
  r.post('/api/seller/profile', async ({ ctx, request, body }) => setHandle(ctx, (await requireSeller(ctx, request)).seller, body));
  // Buyer receipts (BUYER_RECEIPTS): may buyers use the listing photo on theirs?
  r.get('/api/seller/buyer-photos', async ({ ctx, request }) => ({ on: ctx.config.buyerReceipts, ok: Boolean((await requireSeller(ctx, request)).seller.buyer_photo_ok) }));
  r.post('/api/seller/buyer-photos', async ({ ctx, request, body }) => setBuyerPhotoOk(ctx, (await requireSeller(ctx, request)).seller, body));

  r.get('/api/seller/dashboard', async ({ ctx, request }) => {
    const { seller } = await requireSeller(ctx, request);
    const orders = await all(
      ctx.env,
      `SELECT o.id, o.ref, o.status, o.buyer_name, o.paid_at, o.amount, o.seller_payout, d.item_title
       FROM orders o JOIN deals d ON d.id = o.deal_id
       WHERE o.seller_id = ? AND o.status NOT IN ('awaiting_payment', 'cancelled', 'duplicate_refunded')
       ORDER BY o.id DESC LIMIT 50`,
      seller.id,
    );
    const deals = [];
    for (const d of await all(ctx.env, "SELECT * FROM deals WHERE seller_id = ? AND status IN ('open','expired') ORDER BY id DESC LIMIT 20", seller.id)) {
      deals.push(dealView(ctx, await refreshDeal(ctx, d)));
    }
    return {
      seller: sellerView(seller, ctx.config),
      stats: {
        to_ship: orders.filter((o) => o.status === 'paid').length,
        held: orders.filter((o) => HELD_STATUSES.includes(o.status)).reduce((a, o) => a + o.seller_payout, 0),
        completed: orders.filter((o) => o.status === 'completed').length,
      },
      orders,
      deals,
      referral: await referralView(ctx, seller),
      badge: badgeFor(ctx.config, seller, await sellerHistoryFor(ctx, seller)),
    };
  });

  // "Calculate price": the exact delivery fee, fees, buyer total and payout, before creating the link.
  // Pay what's owed from a past dispute now, on the payment page (instead of waiting for a payout).
  r.post('/api/seller/debt/pay', async ({ ctx, request }) => startDebtPayment(ctx, (await requireSeller(ctx, request)).seller));
  // Bank transfer (EscrowPay): "I've sent the money".
  r.post('/api/seller/debt/check', async ({ ctx, request, body }) => checkDebtPayment(ctx, (await requireSeller(ctx, request)).seller, body.tx_ref));

  // TrustGap news and offers by SMS, WhatsApp or email: on or off.
  r.post('/api/seller/marketing', async ({ ctx, request, body }) => {
    const { seller } = await requireSeller(ctx, request);
    await update(ctx.env, 'sellers', seller.id, { marketing_opt_in_at: body.opt_in === true ? iso(ctx.now()) : null });
    return { marketing_opt_in: body.opt_in === true };
  });

  r.post('/api/seller/quote', async ({ ctx, request, body }) => {
    return previewDeal(ctx, body, (await requireSeller(ctx, request)).seller);
  });

  r.post('/api/seller/deals', async ({ ctx, request, body }) => {
    const deal = await createDeal(ctx, (await requireSeller(ctx, request)).seller, body);
    return { deal: { ...dealView(ctx, deal), photos: await dealPhotos(ctx, deal) } };
  });

  r.get('/api/seller/deals/:id', async ({ ctx, request, params }) => {
    const { seller } = await requireSeller(ctx, request);
    const d = await first(ctx.env, 'SELECT * FROM deals WHERE id = ? AND seller_id = ?', Number(params.id), seller.id);
    if (!d) throw notFound('Link not found.');
    const order = await first(ctx.env, "SELECT id FROM orders WHERE deal_id = ? AND status NOT IN ('awaiting_payment','cancelled','duplicate_refunded')", d.id);
    return { deal: { ...dealView(ctx, await refreshDeal(ctx, d)), photos: await dealPhotos(ctx, d) }, order_id: order?.id || null };
  });

  // Templates: saved item details to start new links from (core/templates.js).
  r.get('/api/seller/templates', async ({ ctx, request }) => ({ templates: await listTemplates(ctx, (await requireSeller(ctx, request)).seller) }));
  r.get('/api/seller/templates/:id', async ({ ctx, request, params }) => ({ template: await getTemplate(ctx, (await requireSeller(ctx, request)).seller, params.id) }));
  r.post('/api/seller/templates', async ({ ctx, request, body }) => ({ template: await saveTemplate(ctx, (await requireSeller(ctx, request)).seller, body) }));
  r.post('/api/seller/templates/:id', async ({ ctx, request, params, body }) => ({ template: await saveTemplate(ctx, (await requireSeller(ctx, request)).seller, body, params.id) }));
  r.post('/api/seller/templates/:id/delete', async ({ ctx, request, params }) => deleteTemplate(ctx, (await requireSeller(ctx, request)).seller, params.id));

  r.post('/api/seller/deals/:id/cancel', async ({ ctx, request, params }) => {
    await cancelDeal(ctx, (await requireSeller(ctx, request)).seller, Number(params.id));
    return { ok: true };
  });

  r.get('/api/seller/orders/:id', async ({ ctx, request, params }) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, 'SELECT * FROM orders WHERE id = ? AND seller_id = ?', Number(params.id), seller.id);
    if (!o) throw notFound('Order not found.');
    const d = await first(ctx.env, 'SELECT * FROM deals WHERE id = ?', o.deal_id);
    const row = await first(ctx.env, 'SELECT id, status, category, description, resolution_note, seller_payout, created_at FROM disputes WHERE order_id = ? ORDER BY id DESC', o.id);
    const dispute = row && { ...row, case_ref: caseRef(o, row), update_by: iso(caseUpdateBy(row)) };
    // The seller sees the buyer's name and area, never their refund account or full address.
    return {
      order: {
        id: o.id,
        ref: o.ref,
        status: o.status,
        item_title: d.item_title,
        photos: await dealPhotos(ctx, d),
        seller_payout: o.seller_payout,
        delivery_fee: o.delivery_fee,
        delivery_payer: d.delivery_payer,
        courier: o.courier,
        courier_status: o.courier_status,
        buyer_name: o.buyer_name,
        delivery_state: o.delivery_state,
        delivery_status: o.delivery_status,
        delivery_label: DELIVERY_LABELS[o.delivery_status] || o.delivery_status,
        packing_note: o.packing_note,
        dispatch_photos: await dispatchPhotoDetails(ctx, o.id, { staff: false }),
        dispatch_photos_needed: ctx.config.dispatchPhotos,
        dispatch_photos_max: MAX_DISPATCH_PHOTOS,
        ship_by: o.ship_by,
        delivered_at: o.delivered_at,
        inspection_ends_at: o.inspection_ends_at,
        paid_at: o.paid_at,
        dispatched: Boolean(o.dispatched_at),
        inspection_hours: d.inspection_hours,
        eta: deliveryEstimate(ctx.config, ctx.now(), d, o),
        release: releaseView(o, { dispute, activeReturn: await activeReturn(ctx, o.id) }),
      },
      receipt: await receiptForSeller(ctx, o, d),
      dispute,
      // Includes the return PIN while the item is on its way back, to give the rider at hand-back.
      return: await returnView(ctx, await activeReturn(ctx, o.id), { withPin: true }),
      case: await caseView(ctx, await openCase(ctx, o.id), { viewer: 'seller' }),
      events: await all(ctx.env, 'SELECT type, actor, created_at FROM order_events WHERE order_id = ? ORDER BY id', o.id),
    };
  });

  // A Status receipt for a completed order (STATUS_RECEIPTS).
  r.post('/api/seller/orders/:id/receipt', async ({ ctx, request, params, body }) => saveReceipt(ctx, (await requireSeller(ctx, request)).seller, params.id, body));

  // The seller's evidence when a returned item isn't right: a camera stamp, then the report.
  const sellerReturn = async (ctx, request, id) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, 'SELECT * FROM orders WHERE id = ? AND seller_id = ?', Number(id), seller.id);
    if (!o) throw notFound('Order not found.');
    const ret = await activeReturn(ctx, o.id);
    if (!isOpenReturn(ret)) throw new UserError('There is no return waiting on this order.');
    return { order: o, ret };
  };
  const sellerOrder = async (ctx, request, id) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, 'SELECT * FROM orders WHERE id = ? AND seller_id = ?', Number(id), seller.id);
    if (!o) throw notFound('Order not found.');
    return o;
  };
  // Camera stamps for the seller: a returned item that isn't right, or their side of an open case.
  r.get('/api/seller/orders/:id/photo-stamp', async ({ ctx, request, params }) => {
    const o = await sellerOrder(ctx, request, params.id);
    // Also before booking the courier: the dispatch photos of the item and its packaging.
    if (o.status !== 'paid' && !isOpenReturn(await activeReturn(ctx, o.id)) && !(await openCase(ctx, o.id))) throw new UserError('There is nothing to add photos to on this order.');
    return { stamp: await issueStamp(ctx, o) };
  });
  r.post('/api/seller/orders/:id/statement', async ({ ctx, request, params, body }) => {
    await addStatement(ctx, await sellerOrder(ctx, request, params.id), { party: 'seller', body: body.body, photos: body.photos });
    return { ok: true };
  });
  r.post('/api/seller/orders/:id/return-problem', async ({ ctx, request, params, body }) => {
    await reportReturnProblem(ctx, (await sellerReturn(ctx, request, params.id)).ret, body);
    return { ok: true };
  });

  // The seller confirms they have the item back without the rider entering the PIN.
  r.post('/api/seller/orders/:id/return-received', async ({ ctx, request, params }) => {
    const { seller } = await requireSeller(ctx, request);
    const o = await first(ctx.env, 'SELECT id FROM orders WHERE id = ? AND seller_id = ?', Number(params.id), seller.id);
    if (!o) throw notFound('Order not found.');
    const ret = await activeReturn(ctx, o.id);
    if (!isOpenReturn(ret)) throw new UserError('There is no return waiting on this order.');
    await receiveReturn(ctx, ret, 'seller');
    return { ok: true };
  });

  r.post('/api/seller/orders/:id/book', async ({ ctx, request, params, body }) => {
    await bookPickup(ctx, (await requireSeller(ctx, request)).seller, Number(params.id), body.packing_note, body.photos);
    return { ok: true };
  });
}
