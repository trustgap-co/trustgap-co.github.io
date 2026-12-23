import { first, all, run, insert, update, stmt } from '../lib/db.js';
import { randomToken, humanRef, randomDigits, encrypt, decrypt, safeEqual, signLink } from '../lib/crypto.js';
import { nairaToKobo, formatNaira, buyerPart, halfFee, refundFee, processingCost } from '../lib/money.js';
import { namesMatch } from '../lib/names.js';
import { snapshotTerms } from '../lib/terms.js';
import { refreshDeal, dealPhotoHashes } from './deals.js';
import { checkPromo, buyerPromoUses } from './promo.js';
import { isBuyerCode, checkBuyerCode, buyerCodeFor, holdBuyerCode, rewardBuyerReferral } from './buyer-referrals.js';
import { buyerCodeUses, verifyMember } from './early-access.js';
import { parsePhotos, EVIDENCE_LINK_HOURS } from '../lib/photos.js';
import { checkEvidence, describeFlags } from '../lib/evidence.js';
import { addStatement, openCase } from './statements.js';
import { activeReturn, isOpenReturn, startDoorReturn, receiveReturn, bookPickupReturn } from './returns.js';
import {
  UserError,
  DISPUTE_CATEGORIES,
  FINDINGS,
  HELD_STATUSES,
  iso,
  addHours,
  str,
  requireLength,
  normalisePhone,
  validEmail,
  getSeller,
  getDeal,
  getOrder,
  trackUrl,
  logEvent,
  ledgerRow,
  settlesAt,
  transition,
  fmtDate,
  caseRef,
  caseUpdateBy,
  sandboxName,
} from './common.js';
import { rewardReferral, FREE_DEAL_CODE } from './referrals.js';
import { deliveryEstimate, estimateText } from '../lib/eta.js';
import { alertNewDispute, alertDecision } from './alerts.js';
import { openTransferAccount, flagPaymentReview } from './transfers.js';
import { verifiedBuyer, checkRefundAccount } from './buyers.js';
import { requestForPayment } from './requests.js';

// ---------------------------------------------------------------- buyer checkout

// Simulated payments with live Fez would send a real rider (billed by Fez) for an order nobody paid for.
export const fakePaymentRealCourier = (ctx) => ctx.payments.name === 'mock' && Boolean(ctx.logistics.live);
export const FAKE_PAYMENT_REAL_COURIER = 'Payments are simulated (test mode) but Fez is live, so booking would send a real rider for an unpaid order. Use Fez sandbox for testing, or switch to real payments.';

// Every refund has the payment partner's fee for sending it taken off (₦40, or ₦70 above ₦50,000; the
// buyer accepts this before paying). Returns the ledger rows: the refund sent, and the fee kept.
export function refundRows(ctx, orderId, amount, notBefore) {
  const fee = refundFee(amount, ctx.config.refundFee);
  return [
    ...(amount - fee > 0 ? [ledgerRow(ctx, orderId, 'buyer_refund', amount - fee, 'buyer', 'pending', notBefore)] : []),
    ...(fee > 0 ? [ledgerRow(ctx, orderId, 'refund_fee', fee, 'buyer', 'success')] : []),
  ];
}
export const refundAfterFee = (ctx, amount) => amount - refundFee(amount, ctx.config.refundFee);
const feeNote = (ctx, amount) => {
  const fee = refundFee(amount, ctx.config.refundFee);
  return fee ? ` (${formatNaira(amount - fee)} after the ${formatNaira(fee)} transfer fee)` : '';
};

export async function startCheckout(ctx, deal, promoInput, { acknowledged = false, termsAccepted = false } = {}) {
  deal = await refreshDeal(ctx, deal);
  if (deal.status !== 'open') throw new UserError('This link is no longer available.', 410);
  if ((await getSeller(ctx, deal.seller_id)).suspended_at) throw new UserError('This link isn’t available right now. Contact the seller.', 410);
  const promo = await buyerPromo(ctx, deal, promoInput);
  const ackAt = acknowledged ? iso(ctx.now()) : null;
  const tosAt = termsAccepted ? iso(ctx.now()) : null;
  const { json, hash } = await snapshotTerms(deal, await getSeller(ctx, deal.seller_id), await dealPhotoHashes(ctx, deal), promo, ackAt, tosAt);
  const id = randomToken(15);
  await insert(ctx.env, 'checkouts', { id, deal_id: deal.id, terms_json: json, terms_hash: hash, created_at: iso(ctx.now()) });
  return { checkout_id: id, terms_hash: hash, total: JSON.parse(json).money.buyer_total, promo };
}

// A buyer's early-access code takes 50% off their share of the TrustGap fee on this deal.
// A buyer's invite code (TGB-...) does the same: a friend's code on their first order, or their own
// code to use a reward they earned (core/buyer-referrals.js).
async function buyerPromo(ctx, deal, input) {
  const code = isBuyerCode(input) ? await checkBuyerCode(ctx, input) : await checkPromo(ctx, input);
  if (!code) return null;
  if (deal.promo_code) throw new UserError('This link already has a reduced TrustGap fee. Keep your code for another deal.');
  const discount = halfFee(buyerPart(deal.fee_payer, deal.platform_fee));
  if (!discount) throw new UserError('The seller pays the TrustGap fee on this deal, so your code has nothing to reduce. Keep it for another deal.');
  return { code, discount, kind: isBuyerCode(code) ? 'invite' : 'early_access' };
}

async function getCheckout(ctx, deal, checkoutId) {
  const c = await first(ctx.env, 'SELECT * FROM checkouts WHERE id = ? AND deal_id = ?', str(checkoutId), deal.id);
  if (!c || new Date(c.created_at) < addHours(ctx.now(), -2)) {
    throw new UserError('Your review session expired. Go back to step 1 and confirm the deal again.', 409);
  }
  return c;
}

export async function placeOrder(ctx, { deal, input }) {
  if ((await getSeller(ctx, deal.seller_id)).suspended_at) throw new UserError('This link isn’t available right now. Contact the seller.', 410);
  const checkout = await getCheckout(ctx, deal, input.checkout_id);
  // A deal made from a buyer's request: only that buyer can pay it (with the private key from their
  // pay link), as the person, refund account and identity they verified when they started it.
  const request = deal.request_id ? await requestForPayment(ctx, deal, input.buyer_key) : null;
  const buyerName = request ? request.buyer_name : requireLength(input.buyer_name, 'Full name', 3, 100);
  if (!request && buyerName.split(/\s+/).length < 2) throw new UserError('Enter your full name (first and last name).');
  const buyerPhone = request ? request.buyer_phone : normalisePhone(input.buyer_phone);
  const buyerEmail = request ? request.buyer_email : validEmail(input.buyer_email);
  // A seller can't pay for their own link (fake sales, or moving money through TrustGap).
  const dealSeller = await getSeller(ctx, deal.seller_id);
  if (buyerPhone === dealSeller.phone) throw new UserError('This is your own payment link. A buyer has to pay for it with their own phone number.');
  const refund = request
    ? { bankCode: request.refund_bank_code, bank: { name: request.refund_bank_name }, accountName: request.refund_account_name,
      accountEnc: request.refund_account_enc, last4: request.refund_account_last4 }
    : await checkRefundAccount(ctx, { buyerName, bankCode: input.refund_bank_code, accountNumber: input.refund_account_number });
  const { bankCode, bank, accountName } = refund;

  // The address and every amount come from the link the buyer confirmed in step 1, never from
  // this request. A mismatch means the page is out of date.
  const terms = JSON.parse(checkout.terms_json);
  if (!terms.buyer_acknowledgement) {
    throw new UserError('Go back to step 1 and confirm you’ve read what happens if you change your mind.', 409);
  }
  if (!terms.terms_of_service) {
    throw new UserError('Go back to step 1 and tick the box to accept the TrustGap Terms of Service.', 409);
  }
  const money = terms.money;
  const discount = money.promo_discount || 0;
  const total = deal.buyer_total - discount;
  if (input.expected_total !== undefined && Number(input.expected_total) !== total) {
    throw new UserError(`This deal now costs ${formatNaira(total)}. Please go back to step 1 and check it again.`, 409);
  }
  const inviteUse = discount && isBuyerCode(money.promo_code) ? await buyerCodeFor(ctx, money.promo_code, buyerPhone) : null;
  const promoCode = inviteUse ? inviteUse.code : discount ? await checkPromo(ctx, money.promo_code) : deal.promo_code || null;
  if (discount && !inviteUse) {
    const allowed = await buyerCodeUses(ctx, buyerPhone);
    if ((await buyerPromoUses(ctx, buyerPhone, promoCode)) >= allowed) {
      throw new UserError(`This phone number has already used the early-access code${allowed > 1 ? ` ${allowed} times (all the uses its invites earned)` : ''}. Go back to step 1 and remove it to continue.`, 409);
    }
  }

  const fresh = await refreshDeal(ctx, await getDeal(ctx, deal.id));
  if (fresh.status !== 'open') throw new UserError('This link is no longer available.', 410);
  // Last, as it costs a fee: the buyer's one-time identity check (EscrowPay), or the one from before.
  const buyerPartyId = request?.buyer_party_id || await verifiedBuyer(ctx, { name: buyerName, phone: buyerPhone, email: buyerEmail, input });
  if (buyerPartyId && buyerPartyId === dealSeller.escrow_party_id) throw new UserError('This is your own payment link: the identity you verified is the seller’s. A buyer has to pay for it.');
  const id = await insert(ctx.env, 'orders', {
    ref: humanRef('TG'),
    deal_id: deal.id,
    seller_id: deal.seller_id,
    buyer_token: randomToken(18),
    buyer_name: buyerName,
    buyer_phone: buyerPhone,
    buyer_email: buyerEmail,
    delivery_address: deal.delivery_address,
    delivery_landmark: deal.delivery_landmark,
    delivery_state: deal.delivery_state,
    delivery_fee: deal.delivery_fee,
    platform_fee: deal.platform_fee - discount,
    processing_fee: deal.processing_fee,
    seller_payout: deal.seller_payout,
    promo_code: promoCode,
    promo_discount: discount,
    buyer_ack_at: terms.buyer_acknowledgement.at,
    buyer_terms_accepted_at: terms.terms_of_service.at,
    buyer_marketing_opt_in_at: request ? request.marketing_opt_in_at : input.marketing_opt_in === true || input.marketing_opt_in === 'yes' ? iso(ctx.now()) : null,
    refund_bank_code: bankCode,
    refund_bank_name: bank.name,
    refund_account_enc: refund.accountEnc || await encrypt(refund.accountNumber, ctx.config.appSecret),
    refund_account_last4: refund.last4 || refund.accountNumber.slice(-4),
    refund_account_name: accountName,
    terms_json: checkout.terms_json,
    terms_hash: checkout.terms_hash,
    terms_accepted_at: checkout.created_at,
    amount: total,
    status: 'awaiting_payment',
    tx_ref: 'TGTX-' + randomToken(12),
    buyer_party_id: buyerPartyId,
    created_at: iso(ctx.now()),
  });
  await logEvent(ctx, id, 'buyer', 'terms_accepted', { terms_hash: checkout.terms_hash });
  if (inviteUse) await holdBuyerCode(ctx, inviteUse, buyerPhone, id);
  const order = await getOrder(ctx, id);
  // Bank transfer: an account number shown on the buyer's tracking page. Card: Flutterwave's checkout.
  if (input.pay_method === 'transfer' || !ctx.config.cardPayments) {
    await openTransferAccount(ctx, order);
    return { order: await getOrder(ctx, id), payment_url: `${trackUrl(ctx, order)}&pay=transfer` };
  }
  await update(ctx.env, 'orders', id, { pay_method: 'card' });
  const { url } = await ctx.payments.createCheckout({ order, title: deal.item_title, buyerOrder: true });
  return { order, payment_url: url };
}

export async function retryPayment(ctx, order) {
  const deal = await refreshDeal(ctx, await getDeal(ctx, order.deal_id));
  if (!['awaiting_payment', 'cancelled'].includes(order.status) || deal.status !== 'open') {
    throw new UserError('This order can no longer be paid. Ask the seller for a new link.', 410);
  }
  if (order.payment_review) {
    throw new UserError('A payment for this order is being checked by TrustGap. Please don’t pay again: we’ll contact you within 24 hours.', 409);
  }
  if (!ctx.config.cardPayments) throw new UserError('Card payments aren’t available. Get an account number to pay by bank transfer.', 409);
  // A fresh reference per attempt; providers may reject a reused one.
  await update(ctx.env, 'orders', order.id, { tx_ref: 'TGTX-' + randomToken(12), status: 'awaiting_payment', closed_at: null, pay_method: 'card' });
  const fresh = await getOrder(ctx, order.id);
  const { url } = await ctx.payments.createCheckout({ order: fresh, title: deal.item_title, buyerOrder: true });
  return { payment_url: url };
}

// Idempotent and race-safe. Called from the payment redirect, the webhook and the timers.
// `txRef` can be the order's latest reference or one of its older bank transfer account numbers.
export async function confirmPayment(ctx, txRef, actor = 'system') {
  const ref = str(txRef);
  let order = await first(ctx.env, 'SELECT * FROM orders WHERE tx_ref = ?', ref);
  const account = await first(ctx.env, 'SELECT * FROM transfer_accounts WHERE tx_ref = ?', ref);
  if (!order && account) order = await getOrder(ctx, account.order_id);
  if (!order) return null;
  if (!['awaiting_payment', 'cancelled'].includes(order.status)) {
    // Money sent to one of this order's account numbers after it was paid: refunded after review.
    if (account?.status === 'open') {
      const v = await ctx.payments.verify(ref);
      if (v.status === 'successful') await flagPaymentReview(ctx, order, v, ref, actor, 'paid_twice');
      return getOrder(ctx, order.id);
    }
    return order;
  }
  if (account && account.status !== 'open') return order; // already paid, refunded or with a person

  const v = await ctx.payments.verify(ref);
  if (v.status !== 'successful') {
    if (v.status === 'failed' && order.status === 'awaiting_payment') await logEvent(ctx, order.id, actor, 'payment_failed');
    return getOrder(ctx, order.id);
  }
  // A bank transfer must be the exact amount; a card checkout at least the amount. Anything else
  // never moves the deal on: a person checks it (and the buyer is told not to send more).
  const expected = account ? account.amount : order.amount;
  if (v.currency !== 'NGN' || (account ? v.amount !== expected : v.amount < expected)) {
    await logEvent(ctx, order.id, actor, 'payment_mismatch', { expected, got: v.amount, currency: v.currency });
    await flagPaymentReview(ctx, order, v, ref, actor, 'amount');
    return getOrder(ctx, order.id);
  }
  return markPaid(ctx, order, v, actor, { txRef: ref });
}

// The order is paid: the deal closes, the money is held, both sides are told. Also used when a person
// accepts a payment from the review list (`extra`, any amount over the deal, is refunded to the buyer).
export async function markPaid(ctx, order, v, actor, { txRef = null, extra = 0, review } = {}) {
  const deal = await getDeal(ctx, order.deal_id);
  const now = ctx.now();
  const alreadyPaid = await first(
    ctx.env,
    `SELECT id FROM orders WHERE deal_id = ? AND id != ? AND status IN ('paid','shipping','delivered','disputed','completed','refunded')`,
    deal.id,
    order.id,
  );
  if (alreadyPaid) return refundDuplicate(ctx, order, v, actor);

  const pin = randomDigits(4);
  const shipBy = addHours(now, deal.delivery_days * 24);
  let won;
  try {
    won = await transition(
      ctx,
      order.id,
      ['awaiting_payment', 'cancelled'],
      {
        status: 'paid',
        provider_tx_id: v.providerTxId,
        paid_at: iso(now),
        closed_at: null,
        delivery_pin_enc: await encrypt(pin, ctx.config.appSecret),
        ship_by: iso(shipBy),
        ...(review !== undefined ? { payment_review: review } : {}),
      },
      (h) => [
        h.sql("UPDATE deals SET status = 'paid' WHERE id = ?", deal.id),
        h.insert('ledger', ledgerRow(ctx, order.id, 'collected', v.amount, 'buyer', 'success')),
        h.event(actor, 'payment_received', { amount: v.amount }),
        ...(txRef ? [h.sql("UPDATE transfer_accounts SET status = 'paid' WHERE tx_ref = ?", txRef)] : []),
        ...(extra > 0 ? refundRows(ctx, order.id, extra, iso(settlesAt(ctx, now))).map((r) => h.insert('ledger', r)) : []),
      ],
    );
  } catch (err) {
    // Another order for this deal was marked paid in the same instant (unique index).
    if (/UNIQUE/i.test(String(err.message))) return refundDuplicate(ctx, order, v, actor);
    throw err;
  }
  if (!won) return getOrder(ctx, order.id);
  // A paying buyer is a real user: counts for whoever invited them to early access.
  try { await verifyMember(ctx, order.buyer_phone); } catch (err) { console.error('early-access verify', err.message); }
  if (extra > 0) {
    await sendPendingTransfers(ctx, order.id);
    await ctx.notify.send({ orderId: order.id, event: 'overpayment_refund', phone: order.buyer_phone,
      sms: `TrustGap: you paid ${formatNaira(extra)} more than order ${order.ref} costs. The extra${feeNote(ctx, extra)} is being refunded to your ${order.refund_bank_name} account ending ${order.refund_account_last4}.` });
  }

  const seller = await getSeller(ctx, deal.seller_id);
  await ctx.notify.send({
    orderId: order.id,
    event: 'payment_received_seller',
    phone: seller.phone,
    email: seller.email,
    sms: `TrustGap: payment confirmed. ${order.buyer_name} paid ${formatNaira(order.amount)} for "${deal.item_title}" (order ${order.ref}) and it is secured. Next: pack the item and book pickup in your dashboard before ${fmtDate(shipBy)}. You are paid after delivery and inspection.`,
    emailSubject: `Payment secured: order ${order.ref}`,
  });
  const paidEta = estimateText(deliveryEstimate(ctx.config, ctx.now(), deal, { ...order, status: 'paid', paid_at: iso(ctx.now()), ship_by: iso(shipBy) }));
  await ctx.notify.send({
    orderId: order.id,
    event: 'payment_received_buyer',
    phone: order.buyer_phone,
    email: order.buyer_email,
    sms: courierGivesCode(ctx)
      ? `TrustGap: payment secured. ${formatNaira(order.amount)} for "${deal.item_title}" (order ${order.ref}) is held safely; ${seller.business_name} has been notified and is not paid until you have the item. When it’s dispatched, Fez Delivery will text you a delivery code: inspect the item first, then give the rider the code. Estimated delivery: ${paidEta}. Track: ${trackUrl(ctx, order)}`
      : `TrustGap: payment secured. ${formatNaira(order.amount)} for "${deal.item_title}" (order ${order.ref}) is held safely; ${seller.business_name} has been notified and is not paid until you have the item. Your delivery PIN is ${pin}: inspect the item first, then share it. Estimated delivery: ${paidEta}. Track: ${trackUrl(ctx, order)}`,
    emailSubject: `Your TrustGap order ${order.ref}`,
  });
  return getOrder(ctx, order.id);
}

async function refundDuplicate(ctx, order, v, actor) {
  const now = ctx.now();
  const settles = iso(settlesAt(ctx, now));
  const won = await transition(
    ctx,
    order.id,
    ['awaiting_payment', 'cancelled'],
    { status: 'duplicate_refunded', provider_tx_id: v.providerTxId, paid_at: iso(now), closed_at: iso(now) },
    (h) => [
      h.insert('ledger', ledgerRow(ctx, order.id, 'collected', v.amount, 'buyer', 'success')),
      ...refundRows(ctx, order.id, v.amount, settles).map((r) => h.insert('ledger', r)),
      h.event(actor, 'duplicate_payment_refunded'),
    ],
  );
  if (won) {
    await sendPendingTransfers(ctx, order.id);
    await ctx.notify.send({
      orderId: order.id,
      event: 'duplicate_refund',
      phone: order.buyer_phone,
      email: order.buyer_email,
      sms: `TrustGap: this deal had already been paid for, so your payment of ${formatNaira(v.amount)} is being refunded${feeNote(ctx, v.amount)} to your ${order.refund_bank_name} account ending ${order.refund_account_last4}.`,
    });
  }
  return getOrder(ctx, order.id);
}

export async function revealPin(ctx, order) {
  return order.delivery_pin_enc ? decrypt(order.delivery_pin_enc, ctx.config.appSecret) : null;
}

// Whether the courier gives the recipient its own delivery code (Fez) instead of TrustGap's PIN.
// A booked order or return goes by the courier it was booked with; before booking, the current one.
export const courierGivesCode = (ctx, courier = null) => (courier ? courier === 'fez' : Boolean(ctx.logistics.givesCode));
export const revealCourierCode = (ctx, row) => (row?.courier_code_enc ? decrypt(row.courier_code_enc, ctx.config.appSecret) : null);
// Keeps the courier's code (read with the status) encrypted on the order or return, when it changes.
export async function saveCourierCode(ctx, table, row, code) {
  if (!code || (await revealCourierCode(ctx, row)) === code) return;
  await update(ctx.env, table, row.id, { courier_code_enc: await encrypt(code, ctx.config.appSecret) });
}

// ---------------------------------------------------------------- delivery

// Photos of the item and its packaging, taken before the courier is booked: what went into the box.
export const MAX_DISPATCH_PHOTOS = 3;

export async function bookPickup(ctx, seller, orderId, packingNote, photoInput = []) {
  const order = await first(ctx.env, 'SELECT * FROM orders WHERE id = ? AND seller_id = ?', orderId, seller.id);
  if (!order) throw new UserError('Order not found.', 404);
  const note = str(packingNote).slice(0, 500);
  if (note.length < 5) {
    throw new UserError('Add a short packing note (serial number, colour, what is in the box). It is your evidence if there is a dispute.');
  }
  const min = ctx.config.dispatchPhotos;
  const parsed = await parsePhotos(photoInput, MAX_DISPATCH_PHOTOS);
  if (parsed.length < min) {
    throw new UserError(`Take ${min === 1 ? 'a photo' : `at least ${min} photos`} of the item and its packaging before booking the courier. They are your evidence if the buyer reports a problem.`);
  }
  if (order.status !== 'paid') throw new UserError('Pickup can only be booked for a paid order that has not shipped.');
  // Checked like dispute evidence: camera stamp, and whether a photo is just the listing photo again.
  const photos = await checkEvidence(ctx, order, parsed, {
    listing: await all(ctx.env, 'SELECT position, phash FROM deal_photos WHERE deal_id = ? AND phash IS NOT NULL', order.deal_id),
  });
  if (fakePaymentRealCourier(ctx)) throw new UserError(FAKE_PAYMENT_REAL_COURIER);
  const deal = await getDeal(ctx, order.deal_id);
  // Claim the order first so a double-click can't book two couriers. The photos are saved in the same
  // step (replacing any from an earlier attempt whose courier booking failed).
  const won = await transition(ctx, order.id, ['paid'], {
    status: 'shipping',
    delivery_status: 'booking',
    packing_note: note,
    dispatched_at: iso(ctx.now()),
  }, (h) => [
    h.sql('DELETE FROM dispatch_photos WHERE order_id = ?', order.id),
    ...photos.map((p, i) => h.insert('dispatch_photos', {
      order_id: order.id, position: i + 1, mime: p.mime, data: p.data, sha256: p.sha256, bytes: p.bytes, source: p.source,
      stamp_code: p.stamp_code, captured_at: p.captured_at, phash: p.phash, flags: JSON.stringify(p.flags || []), created_at: iso(ctx.now()),
    })),
  ]);
  if (!won) throw new UserError('Pickup can only be booked for a paid order that has not shipped.');
  let booking;
  try {
    booking = await ctx.logistics.book({ order: { ...order, packing_note: note }, deal, seller, pin: await revealPin(ctx, order) });
  } catch (err) {
    await update(ctx.env, 'orders', order.id, { status: 'paid', delivery_status: 'not_booked', dispatched_at: null });
    throw new UserError(`Could not book the courier: ${err.message}`);
  }
  // Delivery is TrustGap's service: what the courier costs, and TrustGap's margin on top, kept apart.
  const courierCost = Math.min(deal.courier_cost ?? order.delivery_fee, order.delivery_fee);
  const margin = order.delivery_fee - courierCost;
  const ledgerInsert = (kind, amount, to) => stmt(ctx.env, 'INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    order.id, kind, amount, to, 'pending', iso(ctx.now()));
  await ctx.env.DB.batch([
    stmt(ctx.env, "UPDATE orders SET delivery_status = 'booked', delivery_ref = ?, rider_url = ?, courier = ? WHERE id = ?",
      booking.deliveryRef, booking.riderUrl || null, ctx.logistics.name, order.id),
    ledgerInsert('delivery_cost', courierCost, ctx.logistics.name),
    ...(margin > 0 ? [ledgerInsert('delivery_margin', margin, 'trustgap')] : []),
  ]);
  await logEvent(ctx, order.id, 'seller', 'pickup_booked', { delivery_ref: booking.deliveryRef, packing_note: note, photos: photos.length });
  await ctx.notify.send({
    orderId: order.id,
    event: 'pickup_booked',
    phone: order.buyer_phone,
    sms: `TrustGap: the seller is preparing "${deal.item_title}" and a courier pickup is booked (order ${order.ref}). Nothing to do yet; we’ll text you when it’s on the way. Track: ${trackUrl(ctx, order)}`,
  });
  return booking;
}

const DELIVERY_STEPS = {
  picked_up: { from: ['booked'], label: 'Picked up from seller' },
  out_for_delivery: { from: ['booked', 'picked_up', 'attempt_failed'], label: 'Out for delivery' },
  attempt_failed: { from: ['picked_up', 'out_for_delivery'], label: 'Delivery attempt failed' },
  refused: { from: ['picked_up', 'out_for_delivery', 'attempt_failed'], label: 'Refused by buyer at the door' },
  returned: { from: ['refused'], label: 'Returned to seller' },
};
export const DELIVERY_LABELS = {
  not_booked: 'Not booked',
  booking: 'Booking courier',
  booked: 'Pickup booked',
  delivered: 'Delivered',
  ...Object.fromEntries(Object.entries(DELIVERY_STEPS).map(([k, v]) => [k, v.label])),
};

export async function applyDeliveryUpdate(ctx, order, { status, note, actor }) {
  const step = DELIVERY_STEPS[status];
  if (!step) throw new UserError('Unknown delivery update.');
  if (status === 'returned') throw new UserError('Enter the seller’s return PIN to confirm you handed the item back.');
  const reason = str(note).slice(0, 500);
  if (['attempt_failed', 'refused'].includes(status) && reason.length < 3) throw new UserError('Say what happened.');
  const res = await stmt(
    ctx.env,
    `UPDATE orders SET delivery_status = ? WHERE id = ? AND delivery_status IN (${step.from.map(() => '?').join(', ')})`,
    status,
    order.id,
    ...step.from,
  ).run();
  if (res.meta.changes !== 1) {
    throw new UserError(`Cannot mark "${step.label}" while the parcel is "${DELIVERY_LABELS[order.delivery_status] || order.delivery_status}".`);
  }
  if (['picked_up', 'out_for_delivery'].includes(status)) await run(ctx.env, 'UPDATE orders SET picked_up_at = COALESCE(picked_up_at, ?) WHERE id = ?', iso(ctx.now()), order.id);
  await logEvent(ctx, order.id, actor, 'delivery_' + status, reason || null);
  if (status === 'refused') {
    await openDispute(ctx, await getOrder(ctx, order.id), { by: actor, category: 'refused_at_door', description: reason });
    await startDoorReturn(ctx, await getOrder(ctx, order.id), { by: actor });
  } else {
    await deliveryNotice(ctx, order, status, reason);
  }
}

// Texts for each delivery step, each with what to do next. Picked up: both sides; on the way and a
// failed attempt: the buyer.
async function deliveryNotice(ctx, order, stage, reason = '') {
  const seller = await getSeller(ctx, order.seller_id);
  const send = (to, sms) => ctx.notify.send({ orderId: order.id, event: `delivery_${stage}${to === 'seller' ? '_seller' : ''}`, phone: to === 'seller' ? seller.phone : order.buyer_phone, sms });
  if (stage === 'picked_up') {
    const eta = deliveryEstimate(ctx.config, ctx.now(), await getDeal(ctx, order.deal_id), await getOrder(ctx, order.id));
    await send('buyer', `TrustGap: your item for order ${order.ref} has been picked up from the seller.${eta ? ` Expected delivery: ${estimateText(eta)}.` : ''} Keep your phone on; we’ll text you when it’s out for delivery.`);
    await send('seller', `TrustGap: the courier has collected order ${order.ref}. Your part is nearly done; we’ll tell you when it’s delivered.`);
  } else if (stage === 'out_for_delivery') {
    await send('buyer', courierGivesCode(ctx, order.courier)
      ? `TrustGap: order ${order.ref} is on its way to you today. Fez Delivery has texted you a delivery code (it’s also on your TrustGap tracking page). Inspect the item first, then give the rider the code. If it isn’t right, keep the code and report it: ${trackUrl(ctx, order)}`
      : `TrustGap: order ${order.ref} is on its way to you today. When it arrives, inspect it before giving the rider your PIN. If it isn’t right, keep your PIN and report it.`);
  } else if (stage === 'attempt_failed') {
    await send('buyer', `TrustGap: the rider couldn’t deliver order ${order.ref} (${reason}). They will try again; please keep your phone on.`);
  }
}

export async function verifyDeliveryPin(ctx, order, pin, actor) {
  if (order.status !== 'shipping') throw new UserError('This order is not out for delivery.');
  // Take an attempt before checking, in one statement, so guesses sent at the same moment can't
  // all get past the limit (a read-then-add count could be raced by a burst of requests).
  const max = ctx.config.pinMaxAttempts;
  const took = await run(ctx.env, 'UPDATE orders SET pin_attempts = pin_attempts + 1 WHERE id = ? AND pin_attempts < ?', order.id, max);
  if (!took.meta?.changes) throw new UserError('Too many wrong PINs. Contact TrustGap support to continue.');
  if (!safeEqual(str(pin), await revealPin(ctx, order))) {
    await logEvent(ctx, order.id, actor, 'wrong_pin');
    const used = (await first(ctx.env, 'SELECT pin_attempts FROM orders WHERE id = ?', order.id))?.pin_attempts ?? max;
    throw new UserError(`Wrong PIN. ${Math.max(0, max - used)} attempt(s) left.`);
  }
  // The right PIN doesn't use up an attempt.
  await run(ctx.env, 'UPDATE orders SET pin_attempts = MAX(0, pin_attempts - 1) WHERE id = ?', order.id);
  if (!(await markDelivered(ctx, order, actor, 'delivered_with_pin'))) throw new UserError('This order was already updated.');
}

const hoursText = (h) => (h % 24 === 0 && h > 24 ? `${h / 24}-day` : `${h}-hour`);

// Delivery confirmed (by the rider entering the PIN, or by the courier's own status): starts the
// buyer's inspection window. Returns false if the order had already moved on.
export async function markDelivered(ctx, order, actor, eventType) {
  const deal = await getDeal(ctx, order.deal_id);
  const now = ctx.now();
  const ends = addHours(now, deal.inspection_hours);
  const won = await transition(
    ctx,
    order.id,
    ['shipping'],
    { status: 'delivered', delivery_status: 'delivered', delivered_at: iso(now), inspection_ends_at: iso(ends) },
    (h) => [
      h.sql("UPDATE ledger SET status = 'success' WHERE order_id = ? AND kind IN ('delivery_cost', 'delivery_margin')", order.id),
      h.event(actor, eventType),
    ],
  );
  if (!won) return false;
  const seller = await getSeller(ctx, order.seller_id);
  await ctx.notify.send({
    orderId: order.id,
    event: 'delivered_buyer',
    phone: order.buyer_phone,
    sms: `TrustGap: order ${order.ref} was delivered and your ${hoursText(deal.inspection_hours)} inspection window has started. Check everything now. Happy? Confirm on your tracking page. A problem? Report it before ${fmtDate(ends)} (Lagos time): ${trackUrl(ctx, order)}. If you report nothing, the payment is expected to be released to the seller then.`,
  });
  await ctx.notify.send({
    orderId: order.id,
    event: 'delivered_seller',
    phone: seller.phone,
    sms: `TrustGap: order ${order.ref} was delivered. You have completed your part of the deal. Expected release of your payment: when the buyer confirms, or ${fmtDate(ends)} (Lagos time), unless the buyer reports a problem, in which case it is held for review.`,
  });
  return true;
}

// ---------------------------------------------------------------- courier status (Fez)

const STAGE_RANK = { booked: 1, picked_up: 2, out_for_delivery: 3 };

// Reads the parcel's status from the courier and applies it. Called from the Fez webhook (which is
// only a hint) and by the timers, so a missed webhook is caught up within minutes.
export async function syncCourierStatus(ctx, order) {
  if (!order.delivery_ref || order.courier !== ctx.logistics.name) return null;
  const st = await ctx.logistics.getStatus(order.delivery_ref);
  if (!st) return null;
  const changed = Boolean(st.raw && st.raw !== order.courier_status);
  await saveCourierCode(ctx, 'orders', order, st.code);
  if (changed) {
    await update(ctx.env, 'orders', order.id, { courier_status: st.raw });
    await logEvent(ctx, order.id, 'courier', 'courier_status', st.reason ? `${st.raw}: ${st.reason}` : st.raw);
  }
  if (st.stage === 'delivered') {
    if (order.status === 'shipping') await markDelivered(ctx, order, 'courier', 'delivered_by_courier');
  } else if (STAGE_RANK[st.stage] && (STAGE_RANK[order.delivery_status] || 0) < STAGE_RANK[st.stage]) {
    await run(ctx.env, "UPDATE orders SET delivery_status = ?, picked_up_at = COALESCE(picked_up_at, ?) WHERE id = ? AND status = 'shipping'",
      st.stage, ['picked_up', 'out_for_delivery'].includes(st.stage) ? iso(ctx.now()) : null, order.id);
    await deliveryNotice(ctx, order, st.stage);
  } else if (st.stage === 'problem' && /reject|refus/i.test(st.raw || '') && order.status === 'shipping') {
    // Fez's rider recorded a refusal at the door: same as our rider's "Buyer refused item".
    await openDispute(ctx, order, { by: 'courier', category: 'refused_at_door', description: `Refused at the door (courier: ${st.raw}${st.reason ? `: ${st.reason}` : ''}).` });
    await run(ctx.env, "UPDATE orders SET delivery_status = 'refused' WHERE id = ?", order.id);
    await startDoorReturn(ctx, await getOrder(ctx, order.id), { by: 'courier' });
  } else if (changed && st.stage === 'problem' && /reject|refus/i.test(st.raw || '') && order.status === 'disputed' && (await openCase(ctx, order.id))) {
    // The buyer reported first; Fez's record of the refusal joins the same case.
    await addStatement(ctx, order, { party: 'courier', body: `Fez recorded: ${st.raw}${st.reason ? `: ${st.reason}` : ''}.`, parcel: 'rider' });
  } else if (st.stage === 'returned' && order.delivery_status !== 'returned') {
    await update(ctx.env, 'orders', order.id, { delivery_status: 'returned' });
    if (order.status === 'shipping') {
      await openDispute(ctx, await getOrder(ctx, order.id), {
        by: 'courier',
        category: 'returned_by_courier',
        description: `The courier returned the parcel${st.reason ? `: ${st.reason}` : ''}.`,
      });
    }
    // Fez carries the parcel back on the original order, which holds the buyer's PIN, not the
    // seller's; Fez's "returned" is the record that the seller has it back.
    const ret = await activeReturn(ctx, order.id);
    if (!ret) await startDoorReturn(ctx, await getOrder(ctx, order.id), { received: true });
    else if (ret.kind === 'door') await receiveReturn(ctx, ret, 'courier');
  }
  return st;
}

// ---------------------------------------------------------------- disputes & money out

// Problems that are about the item itself: the buyer must show it in at least one photo.
export const PHOTO_REQUIRED = ['wrong_item', 'damaged', 'not_as_described', 'counterfeit'];
export const MAX_DISPUTE_PHOTOS = 2;

// A buyer reporting while the parcel is out for delivery says where it is now: 'rider' (they refused it
// and the rider took it back) or 'buyer' (the rider left it with them). Either way the return to the
// seller starts straight away: a refused item always goes back, and the review only decides who pays.
export const PARCEL_LOCATIONS = { rider: 'The rider took it back', buyer: 'I still have it' };
export async function openDispute(ctx, order, { by, category, description, photos: photoInput, parcel }) {
  if (!DISPUTE_CATEGORIES[category]) throw new UserError('Choose what went wrong.');
  const duringDelivery = by === 'buyer' && order.status === 'shipping' && category !== 'not_delivered';
  if (duringDelivery && !PARCEL_LOCATIONS[parcel]) throw new UserError('Tell us where the parcel is now: did the rider take it back, or do you still have it?');
  const text = str(description).slice(0, 2000);
  if (text.length < 3) throw new UserError('Describe the problem.');
  const photos = await checkedEvidence(ctx, order, await parsePhotos(photoInput, MAX_DISPUTE_PHOTOS));
  if (by === 'buyer' && PHOTO_REQUIRED.includes(category) && !photos.length) {
    throw new UserError('Add at least one photo showing the problem with the item.');
  }
  if (!['paid', 'shipping', 'delivered'].includes(order.status)) throw new UserError('A problem can no longer be reported on this order.');
  if (by === 'buyer' && order.status === 'delivered' && new Date(order.inspection_ends_at) <= ctx.now()) {
    throw new UserError('The inspection period has ended.');
  }
  const won = await transition(ctx, order.id, [order.status], { status: 'disputed' }, (h) => [
    h.insert('disputes', { order_id: order.id, opened_by: by, category, description: text, status: 'open', parcel_location: duringDelivery ? parcel : category === 'refused_at_door' ? 'rider' : null, created_at: iso(ctx.now()) }),
    // Saved in the same step as the dispute, so a report never exists without its photos.
    ...photos.map((p, i) => evidencePhotoStmt(h, ctx, order.id, i + 1, p)),
    h.event(by, 'dispute_opened', { category, description: text, photos: photos.length }),
  ]);
  if (!won) throw new UserError('This order changed while you were reporting. Refresh and try again.', 409);
  const seller = await getSeller(ctx, order.seller_id);
  const dFee = (await getDeal(ctx, order.deal_id)).dispute_fee;
  const dispute = await first(ctx.env, 'SELECT * FROM disputes WHERE order_id = ? ORDER BY id DESC', order.id);
  // Both sides hear the same facts: a case reference, that the money stays put, and when to expect news.
  const common = `Case ${caseRef(order, dispute)} (${DISPUTE_CATEGORIES[category]}) is now under review and the money stays held. We’ll update you by ${fmtDate(caseUpdateBy(dispute))}.${
    dFee ? ` If TrustGap has to decide, whoever is at fault pays a dispute fee of ${formatNaira(dFee)}.` : ''}`;
  const sms = `TrustGap: a problem was reported on order ${order.ref}. ${common}`;
  await ctx.notify.send({ orderId: order.id, event: 'dispute_opened', phone: order.buyer_phone,
    sms: by === 'buyer' ? `TrustGap: we have received your report on order ${order.ref}. ${common} Keep the item and packaging safe; we may ask for more evidence.` : sms });
  await ctx.notify.send({ orderId: order.id, event: 'dispute_opened', phone: seller.phone,
    sms: `${sms} Add your side and any photos from your order page; we read both sides before deciding.` });
  await alertNewDispute(ctx, order.id);
  if (duringDelivery) await startReturnAfterRefusal(ctx, await getOrder(ctx, order.id), parcel);
}

// The buyer refused the parcel during delivery: the same rider takes it back, or, if it was left
// with the buyer, a courier is booked to collect it. A courier error doesn't undo the report: staff
// see it in the timeline and can book the return from the order page.
async function startReturnAfterRefusal(ctx, order, parcel) {
  try {
    if (parcel === 'rider') {
      await run(ctx.env, "UPDATE orders SET delivery_status = 'refused' WHERE id = ?", order.id);
      await startDoorReturn(ctx, order, { by: 'buyer' });
    } else {
      await bookPickupReturn(ctx, order, { parcelWithBuyer: true, by: 'buyer' });
    }
  } catch (err) {
    await logEvent(ctx, order.id, 'system', 'return_booking_failed', err.message);
  }
}

// Evidence photos with how they were taken and what the checks found (see lib/evidence.js), compared
// with the order's listing photos and any evidence already sent in this case.
export async function checkedEvidence(ctx, order, photos) {
  if (!photos.length) return photos;
  const listing = await all(ctx.env, 'SELECT position, phash FROM deal_photos WHERE deal_id = ? AND phash IS NOT NULL', order.deal_id);
  const earlier = await all(ctx.env, 'SELECT p.phash FROM dispute_photos p JOIN disputes d ON d.id = p.dispute_id WHERE d.order_id = ? AND p.phash IS NOT NULL', order.id);
  return checkEvidence(ctx, order, photos, { listing, earlier });
}

// One evidence photo, saved with the newest dispute on the order (inside a transition batch).
export function evidencePhotoStmt(h, ctx, orderId, position, p) {
  return h.sql(
    `INSERT INTO dispute_photos (dispute_id, position, mime, data, sha256, bytes, source, stamp_code, captured_at, phash, flags, created_at)
     SELECT (SELECT MAX(id) FROM disputes WHERE order_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE 1`,
    orderId, position, p.mime, p.data, p.sha256, p.bytes, p.source, p.stamp_code, p.captured_at, p.phash, JSON.stringify(p.flags || []), iso(ctx.now()));
}

// For the admin and team: each evidence photo's address with how it was taken and any warnings.
export async function evidenceDetails(ctx, disputeId, { statementId = null } = {}) {
  const rows = await all(ctx.env, 'SELECT id, source, stamp_code, captured_at, flags FROM dispute_photos WHERE dispute_id = ? AND statement_id IS ? ORDER BY position', disputeId, statementId);
  const until = addHours(ctx.now(), EVIDENCE_LINK_HOURS);
  return Promise.all(rows.map(async (r) => ({
    url: `${ctx.config.apiUrl}/api/evidence/${await signLink(ctx.config.appSecret, `dp${r.id}`, until)}`,
    source: r.source || 'upload',
    stamp_code: r.stamp_code,
    captured_at: r.captured_at,
    warnings: describeFlags(JSON.parse(r.flags || '[]')),
  })));
}

// The seller's dispatch photos with how they were taken and any warnings (staff), or just their
// addresses (the seller's own order page). Signed links, valid for a couple of hours.
export async function dispatchPhotoDetails(ctx, orderId, { staff = true } = {}) {
  const rows = await all(ctx.env, 'SELECT id, source, stamp_code, captured_at, flags FROM dispatch_photos WHERE order_id = ? ORDER BY position', orderId);
  const until = addHours(ctx.now(), EVIDENCE_LINK_HOURS);
  return Promise.all(rows.map(async (r) => {
    const url = `${ctx.config.apiUrl}/api/evidence/${await signLink(ctx.config.appSecret, `xp${r.id}`, until)}`;
    return staff ? { url, source: r.source || 'upload', stamp_code: r.stamp_code, captured_at: r.captured_at, warnings: describeFlags(JSON.parse(r.flags || '[]')) } : url;
  }));
}

// Signed addresses of a dispute's photos, valid for a couple of hours (GET /api/evidence/:token).
export async function evidenceUrls(ctx, disputeId, { statementId = null } = {}) {
  const rows = await all(ctx.env, 'SELECT id FROM dispute_photos WHERE dispute_id = ? AND statement_id IS ? ORDER BY position', disputeId, statementId);
  const until = addHours(ctx.now(), EVIDENCE_LINK_HOURS);
  return Promise.all(rows.map(async (r) => `${ctx.config.apiUrl}/api/evidence/${await signLink(ctx.config.appSecret, `dp${r.id}`, until)}`));
}

// Staff decide a dispute. Any refund for an item the buyer received (or refused at the door) needs
// the item back with the seller first, however cheap: the decision is saved, a return is booked if
// one isn't already under way, and the money waits until the seller has the item (settleAfterReturn).
// `by` is who decided: 'admin', or 'team:<name>' for a team member with a "Decide a dispute" task.
export async function resolveDispute(ctx, disputeId, input, { by = 'admin' } = {}) {
  const dispute = await first(ctx.env, 'SELECT * FROM disputes WHERE id = ?', disputeId);
  if (!dispute || dispute.status !== 'open') throw new UserError('Dispute not found or already resolved.');
  const order = await getOrder(ctx, dispute.order_id);
  const buyerRefund = nairaToKobo(input.buyer_refund ?? '0');
  const sellerPayout = nairaToKobo(input.seller_payout ?? '0');
  const sellerCharge = nairaToKobo(input.seller_charge ?? '0');
  if ([buyerRefund, sellerPayout, sellerCharge].includes(null)) throw new UserError('Amounts must be numbers.');
  if (buyerRefund + sellerPayout > order.amount) {
    throw new UserError(`Refund plus payout cannot exceed the ${formatNaira(order.amount)} collected.`);
  }
  const note = requireLength(input.note, 'Decision note', 10, 2000);
  const fault = str(input.fault || 'none');
  if (!FAULTS[fault]) throw new UserError('Choose who is at fault.');
  // The decision log (FINDINGS): what the evidence showed, and whether a rule could have decided it.
  const finding = str(input.finding);
  if (!FINDINGS[finding]) throw new UserError('Choose what the evidence showed.');
  const automatable = { yes: 1, no: 0 }[str(input.automatable).toLowerCase()];
  if (automatable === undefined) throw new UserError('Say whether a fixed rule could have made this decision (yes or no).');
  const logDecision = () => run(ctx.env, 'UPDATE disputes SET finding = ?, automatable = ? WHERE id = ?', finding, automatable, dispute.id);
  const decision = { buyerRefund, sellerPayout, sellerCharge, note, by, fault, ...applyDisputeFee((await getDeal(ctx, order.deal_id)).dispute_fee, fault, { buyerRefund, sellerPayout, sellerCharge }) };

  let ret = await activeReturn(ctx, order.id);
  const withBuyer = Boolean(order.delivered_at) || dispute.parcel_location === 'buyer';
  // When the item goes back to the seller (refused at the door, or any refund after delivery), the
  // sale didn't happen: the seller gets the item, never money as well.
  // Exception: the seller accepted the return but reported it isn't what was delivered (swapped,
  // damaged), so they may be owed money for it.
  if (sellerPayout > 0 && ((ret && !ret.problem_at) || (buyerRefund > 0 && withBuyer && !ret))) { // before the fee, as staff entered them
    throw new UserError(ret
      ? 'The item is back with the seller (or on its way), so the seller can’t also be paid. Refund the buyer, with or without the delivery deductions.'
      : 'A refund means the item goes back to the seller, so the seller can’t also be paid. Choose a refund or a payout, not both.');
  }
  if (buyerRefund > 0 && withBuyer && !ret) ret = await bookPickupReturn(ctx, order, { parcelWithBuyer: true });
  if (isOpenReturn(ret) && buyerRefund > 0) {
    const res = await run(
      ctx.env,
      "UPDATE disputes SET status = 'awaiting_return', resolution_note = ?, buyer_refund = ?, seller_payout = ?, seller_charge = ?, decided_by = ?, fault = ?, dispute_fee = ?, dispute_fee_taken = ? WHERE id = ? AND status = 'open'",
      note, decision.buyerRefund, decision.sellerPayout, decision.sellerCharge, by, fault, decision.disputeFee, decision.feeTaken, dispute.id,
    );
    if (res.meta.changes !== 1) throw new UserError('This dispute was already decided.');
    await logEvent(ctx, order.id, by, 'dispute_decided_after_return', { buyerRefund: decision.buyerRefund, sellerPayout: decision.sellerPayout, sellerCharge: decision.sellerCharge, fault, disputeFee: decision.disputeFee, note });
    const seller = await getSeller(ctx, order.seller_id);
    const sms = `TrustGap decision on ${order.ref}. ${decisionSummary({ ...decision, refundFeeKobo: refundFee(decision.buyerRefund, ctx.config.refundFee) })} The refund is sent once the seller has the item back.`;
    await ctx.notify.send({ orderId: order.id, event: 'dispute_decided', phone: order.buyer_phone, email: order.buyer_email, sms });
    await ctx.notify.send({ orderId: order.id, event: 'dispute_decided', phone: seller.phone, email: seller.email, sms });
    await logDecision();
    await alertDecision(ctx, order, dispute, { by, summary: decisionSummary(decision) });
    return { waiting_for_return: true };
  }
  await settleDispute(ctx, order, dispute, decision);
  await logDecision();
  await alertDecision(ctx, order, dispute, { by, summary: decisionSummary(decision) });
  return { waiting_for_return: false };
}

// Called when a return is received: pays out a decision that was waiting for it. False if none was.
export async function settleAfterReturn(ctx, order) {
  const dispute = await first(ctx.env, "SELECT * FROM disputes WHERE order_id = ? AND status = 'awaiting_return' ORDER BY id DESC", order.id);
  if (!dispute) return false;
  await settleDispute(ctx, order, dispute, {
    buyerRefund: dispute.buyer_refund, sellerPayout: dispute.seller_payout, sellerCharge: dispute.seller_charge, note: dispute.resolution_note, by: dispute.decided_by || 'admin',
    fault: dispute.fault || 'none', disputeFee: dispute.dispute_fee || 0, feeTaken: dispute.dispute_fee_taken || 0,
  });
  return true;
}

// Who TrustGap found at fault. The buyer or seller at fault pays the deal's dispute fee; the courier
// or no one at fault means no fee.
export const FAULTS = { buyer: 'The buyer', seller: 'The seller', courier: 'The courier', none: 'No one (or both)' };

// Applies the dispute fee to amounts entered before it. The buyer's fee comes out of their refund; the
// seller's out of their payout, and anything not covered is added to what they owe TrustGap. If the
// buyer at fault gets nothing back, there is nothing to take it from, so it isn't charged.
// `disputeFee` is the fee charged; `feeTaken` the part kept from the money held for this order.
export function applyDisputeFee(fee, fault, { buyerRefund, sellerPayout, sellerCharge }) {
  if (!fee || !['buyer', 'seller'].includes(fault)) return { disputeFee: 0, feeTaken: 0 };
  if (fault === 'buyer') {
    const taken = Math.min(fee, buyerRefund);
    return { buyerRefund: buyerRefund - taken, disputeFee: taken, feeTaken: taken };
  }
  const taken = Math.min(fee, sellerPayout);
  return { sellerPayout: sellerPayout - taken, sellerCharge: sellerCharge + fee - taken, disputeFee: fee, feeTaken: taken };
}

const decisionSummary = ({ buyerRefund, sellerPayout, sellerCharge, note, fault, disputeFee: dFee, refundFeeKobo = 0 }) =>
  `Refund to buyer: ${formatNaira(buyerRefund)}${refundFeeKobo ? ` (${formatNaira(buyerRefund - refundFeeKobo)} after the ${formatNaira(refundFeeKobo)} transfer fee)` : ''}. Paid to seller: ${formatNaira(sellerPayout)}.${
    sellerCharge > 0 ? ` Charged to seller: ${formatNaira(sellerCharge)}.` : ''
  }${dFee ? ` At fault: the ${fault}, who pays the ${formatNaira(dFee)} dispute fee (included above).` : ''} Reason: ${note}`;

async function settleDispute(ctx, order, dispute, { buyerRefund, sellerPayout, sellerCharge, note, by = 'admin', fault = 'none', disputeFee: dFee = 0, feeTaken = 0 }) {
  const now = iso(ctx.now());
  const retained = order.amount - buyerRefund - sellerPayout - feeTaken;
  const settles = iso(settlesAt(ctx, order.paid_at));

  const won = await transition(
    ctx,
    order.id,
    ['disputed'],
    { status: sellerPayout > 0 ? 'completed' : 'refunded', closed_at: now },
    (h) => [
      h.sql(
        "UPDATE disputes SET status = 'resolved', resolution_note = ?, buyer_refund = ?, seller_payout = ?, seller_charge = ?, resolved_at = ?, decided_by = ?, fault = ?, dispute_fee = ?, dispute_fee_taken = ? WHERE id = ? AND status IN ('open', 'awaiting_return')",
        note, buyerRefund, sellerPayout, sellerCharge, now, by, fault, dFee, feeTaken, dispute.id,
      ),
      h.sql('UPDATE sellers SET amount_owed = amount_owed + ? WHERE id = ?', sellerCharge, order.seller_id),
      h.sql("UPDATE ledger SET status = 'success' WHERE order_id = ? AND kind IN ('delivery_cost', 'delivery_margin')", order.id),
      ...(buyerRefund > 0 ? refundRows(ctx, order.id, buyerRefund, settles).map((r) => h.insert('ledger', r)) : []),
      ...(sellerPayout > 0 ? [h.insert('ledger', ledgerRow(ctx, order.id, 'seller_payout', sellerPayout, 'seller', 'pending', settles))] : []),
      ...(retained > 0 ? [h.insert('ledger', ledgerRow(ctx, order.id, 'platform_retained', retained, 'trustgap', 'success'))] : []),
      // The dispute fee: kept from the held money now, or added to the seller's debt (status 'owed').
      ...(feeTaken > 0 ? [h.insert('ledger', ledgerRow(ctx, order.id, 'dispute_fee', feeTaken, fault, 'success'))] : []),
      ...(dFee > feeTaken ? [h.insert('ledger', ledgerRow(ctx, order.id, 'dispute_fee', dFee - feeTaken, fault, 'owed'))] : []),
      h.event(by, 'dispute_resolved', { buyerRefund, sellerPayout, sellerCharge, fault, disputeFee: dFee, note }),
    ],
  );
  if (!won) throw new UserError('This order was already decided.');
  await sendPendingTransfers(ctx, order.id);

  const seller = await getSeller(ctx, order.seller_id);
  const summary = decisionSummary({ buyerRefund, sellerPayout, sellerCharge, note, fault, disputeFee: dFee, refundFeeKobo: refundFee(buyerRefund, ctx.config.refundFee) });
  await ctx.notify.send({ orderId: order.id, event: 'dispute_resolved', phone: order.buyer_phone, email: order.buyer_email, sms: `TrustGap decision on ${order.ref}. ${summary}` });
  await ctx.notify.send({ orderId: order.id, event: 'dispute_resolved', phone: seller.phone, email: seller.email, sms: `TrustGap decision on ${order.ref}. ${summary}` });
}

export async function releaseToSeller(ctx, order, reason) {
  if (order.status !== 'delivered') throw new UserError('Payment can only be released after delivery.');
  const seller = await getSeller(ctx, order.seller_id);
  // What TrustGap gave away on this order (a free deal, the seller's or the buyer's early-access code),
  // recorded for the ledger's giveaways (status 'info': no money moves).
  const deal = await getDeal(ctx, order.deal_id);
  const waived = [
    ...(deal.fee_waived > 0 ? [[deal.fee_waived, deal.promo_code === FREE_DEAL_CODE ? 'referral' : 'promo']] : []),
    ...(order.promo_discount > 0 ? [[order.promo_discount, isBuyerCode(order.promo_code) ? 'buyer_referral' : 'promo']] : []),
  ];
  const recovered = Math.min(seller.amount_owed, order.seller_payout);
  const payout = order.seller_payout - recovered;
  const settles = settlesAt(ctx, order.paid_at);
  const won = await transition(ctx, order.id, ['delivered'], { status: 'completed', closed_at: iso(ctx.now()) }, (h) => [
    ...(recovered > 0
      ? [
          h.sql('UPDATE sellers SET amount_owed = amount_owed - ? WHERE id = ?', recovered, seller.id),
          h.insert('ledger', ledgerRow(ctx, order.id, 'debt_recovered', recovered, 'seller', 'success')),
        ]
      : []),
    // The TrustGap fee collected (on links made before the one-fee change, its separate processing line
    // too), and what the payment partner kept from it, as a cost.
    h.insert('ledger', ledgerRow(ctx, order.id, 'platform_fee', order.platform_fee + order.processing_fee, 'trustgap', 'success')),
    h.insert('ledger', ledgerRow(ctx, order.id, 'processing_fee', processingCost(order.amount, payout, ctx.config.processing), ctx.payments.name === 'mock' ? 'flutterwave' : ctx.payments.name, 'success')),
    ...(payout > 0 ? [h.insert('ledger', ledgerRow(ctx, order.id, 'seller_payout', payout, 'seller', 'pending', iso(settles)))] : []),
    ...waived.map(([amount, why]) => h.insert('ledger', ledgerRow(ctx, order.id, 'fee_waived', amount, why, 'info'))),
    h.event(reason === 'buyer_confirmed' ? 'buyer' : 'system', reason),
  ]);
  if (!won) return false;
  // A completed, undisputed order may earn whoever invited this seller a free deal.
  try { await rewardReferral(ctx, order); } catch (err) { console.error('referral reward failed', order.ref, err.message); }
  try { await rewardBuyerReferral(ctx, order); } catch (err) { console.error('buyer referral reward failed', order.ref, err.message); }
  await sendPendingTransfers(ctx, order.id);
  await ctx.notify.send({
    orderId: order.id,
    event: 'payout_released',
    phone: seller.phone,
    email: seller.email,
    sms: `TrustGap: ${formatNaira(payout)} for order ${order.ref} has been released to your ${seller.payout_bank_name} account${
      settles > ctx.now() ? ` and will be sent on ${fmtDate(settles)}, once the buyer's payment has settled` : ''
    }.${recovered ? ` (${formatNaira(recovered)} was deducted for what you owed.)` : ''} Same buyer again? Send a new link: we handle the delivery every time.${reviewAsk(ctx)}`,
  });
  await ctx.notify.send({
    orderId: order.id,
    event: 'order_complete',
    phone: order.buyer_phone,
    email: order.buyer_email,
    emailSubject: `Order ${order.ref} is complete`,
    // The repeat-deal nudge: once buyer and seller trust each other, the delivery is still a reason to come back.
    sms: `TrustGap: order ${order.ref} is complete and the seller has been paid. Thank you! Buying from this seller again? Ask for a TrustGap link: payment protected and delivery sorted, door to door. ${ctx.config.siteUrl}${reviewAsk(ctx)}`,
  });
  return true;
}

// After a completed deal: the best moment to ask both sides for a Google review.
const reviewAsk = (ctx) => (ctx.config.googleReviews.reviewUrl ? ` Happy with TrustGap? Please leave us a Google review: ${ctx.config.googleReviews.reviewUrl}` : '');

const TRANSFER_KINDS = "('seller_payout', 'buyer_refund')";

// Sends the order's payouts/refunds that are due now. Ones waiting for settlement go out later
// with the timers (core/jobs.js).
export async function sendPendingTransfers(ctx, orderId) {
  const rows = await all(
    ctx.env,
    `SELECT id FROM ledger WHERE order_id = ? AND status = 'pending' AND kind IN ${TRANSFER_KINDS} AND (not_before IS NULL OR not_before <= ?)`,
    orderId,
    iso(ctx.now()),
  );
  for (const r of rows) await sendTransfer(ctx, r.id);
}

// Sends one ledger row as a bank transfer, safely:
//  - The row is claimed first, so two workers never send it at once.
//  - Each attempt has a fixed reference (TGT-<row>-<attempt>), which Flutterwave uses to refuse
//    duplicates. If we don't know whether an attempt went through (timeout, network error), it is
//    retried with the SAME reference, so the seller can never be paid twice.
//  - Only a confirmed failure moves to a new attempt (new reference), up to maxTransferAttempts;
//    after that the row is flagged "needs_attention" for admin.
// Failures are recorded, never thrown, so a provider outage doesn't undo a decision.
export async function sendTransfer(ctx, ledgerId, { manual = false } = {}) {
  const from = manual ? "('pending', 'unknown', 'failed', 'needs_attention')" : "('pending', 'unknown', 'failed')";
  const claim = await run(
    ctx.env,
    `UPDATE ledger SET
       attempt = CASE WHEN status IN ('failed', 'needs_attention') THEN attempt + 1 ELSE attempt END,
       transfer_ref = 'TGT-' || id || '-' || CASE WHEN status IN ('failed', 'needs_attention') THEN attempt + 1 ELSE attempt END,
       status = 'sending'
     WHERE id = ? AND status IN ${from} AND kind IN ${TRANSFER_KINDS} AND (not_before IS NULL OR not_before <= ?)`,
    ledgerId,
    iso(ctx.now()),
  );
  const row = await first(ctx.env, 'SELECT * FROM ledger WHERE id = ?', ledgerId);
  if (claim.meta.changes !== 1) return row;
  const order = await getOrder(ctx, row.order_id);
  let dest;
  if (row.kind === 'seller_payout') {
    const s = await getSeller(ctx, order.seller_id);
    if (s.suspended_at) {
      // Suspended: the payout waits, and goes out when the seller is unsuspended (core/suspension.js).
      await update(ctx.env, 'ledger', row.id, { status: 'held' });
      return { ...row, status: 'held' };
    }
    dest = { bankCode: s.payout_bank_code, accountNumber: s.payout_account_number, accountName: s.payout_account_name };
  } else {
    dest = {
      bankCode: order.refund_bank_code,
      accountNumber: await decrypt(order.refund_account_enc, ctx.config.appSecret),
      accountName: order.refund_account_name,
    };
  }
  try {
    const res = await ctx.payments.transfer({ ...dest, kind: row.kind, order, amount: row.amount, narration: `TrustGap ${order.ref}`, reference: row.transfer_ref, ledgerId: row.id });
    await update(ctx.env, 'ledger', row.id, {
      status: res.status === 'success' ? 'success' : 'submitted',
      provider_ref: res.providerRef || null,
      last_error: null,
    });
  } catch (err) {
    await recordTransferFailure(ctx, row, err);
  }
  return first(ctx.env, 'SELECT * FROM ledger WHERE id = ?', ledgerId);
}

async function recordTransferFailure(ctx, row, err) {
  const message = String(err.message).slice(0, 300);
  if (err.duplicate) {
    // Flutterwave already has this reference: the earlier attempt did go through. Wait for its result.
    await update(ctx.env, 'ledger', row.id, { status: 'submitted', last_error: null });
    return;
  }
  const status = !err.definite ? 'unknown' : row.attempt >= ctx.config.maxTransferAttempts ? 'needs_attention' : 'failed';
  await update(ctx.env, 'ledger', row.id, { status, last_error: message });
  await logEvent(ctx, row.order_id, 'system', status === 'needs_attention' ? 'transfer_needs_attention' : 'transfer_failed', {
    ledger_id: row.id,
    reference: row.transfer_ref,
    error: message,
  });
  if (status === 'needs_attention') {
    try { await alertTransferStuck(ctx, row, message); } catch (e) { console.error('transfer alert failed', row.id, e.message); }
  }
}

// A payout or refund that failed every attempt: the admin is texted (they retry it from the Ledger
// once fixed), and a seller is asked to check the bank account in Settings.
async function alertTransferStuck(ctx, row, reason) {
  const order = await getOrder(ctx, row.order_id);
  const what = row.kind === 'seller_payout' ? 'seller payout' : 'buyer refund';
  if (ctx.config.adminAlertPhone) {
    await ctx.notify.send({ orderId: order.id, event: 'staff_alert_transfer', phone: normalisePhone(ctx.config.adminAlertPhone),
      sms: `TrustGap alert: the ${what} of ${formatNaira(row.amount)} on order ${order.ref} failed ${row.attempt} times (${String(reason).slice(0, 120)}). Check it and retry from Admin → Ledger.` });
  }
  if (row.kind === 'seller_payout') {
    const seller = await getSeller(ctx, order.seller_id);
    await ctx.notify.send({ orderId: order.id, event: 'payout_failed', phone: seller.phone, email: seller.email,
      sms: `TrustGap: we couldn't send ${formatNaira(row.amount)} for order ${order.ref} to your bank account. Please check your payout account in Settings. Your money is safe and we'll send it again once it's fixed.` });
  }
}

// Final result of a submitted transfer, from Flutterwave's webhook or the reconciliation timer.
// The status always comes from Flutterwave's API, never from the webhook body.
export async function settleTransfer(ctx, { reference, providerRef }) {
  const row = reference
    ? await first(ctx.env, 'SELECT * FROM ledger WHERE transfer_ref = ?', reference)
    : await first(ctx.env, 'SELECT * FROM ledger WHERE provider_ref = ?', providerRef);
  if (!row || !['submitted', 'unknown'].includes(row.status)) return row;
  const result = await ctx.payments.verifyTransfer({ providerRef: providerRef || row.provider_ref, reference: row.transfer_ref });
  if (result.status === 'success') {
    await update(ctx.env, 'ledger', row.id, { status: 'success', provider_ref: result.providerRef || row.provider_ref, last_error: null });
  } else if (result.status === 'failed') {
    const err = Object.assign(new Error(result.reason || 'Transfer failed at the bank'), { definite: true });
    await recordTransferFailure(ctx, row, err);
  }
  return first(ctx.env, 'SELECT * FROM ledger WHERE id = ?', row.id);
}

export { HELD_STATUSES };
