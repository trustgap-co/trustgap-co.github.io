// Pay by bank transfer. Each payment attempt gets a temporary account number (a Flutterwave dynamic
// virtual account) for the exact amount, valid for TRANSFER_ACCOUNT_MINUTES (60 by default). Every
// account keeps its own reference, so money sent to an older number is still matched to its order.
//
// Nothing moves on a buyer's word, a screenshot or an SMS alert: an order is paid only when the
// payment provider confirms the money (core/orders.js → confirmPayment).
//
// A payment that doesn't fit (wrong amount, or money arriving for an order that was already paid)
// never moves the deal on. It is put on the order's review list, the buyer is told not to send more,
// and the admin and the Customer Relations Admin get an SMS. A person then accepts it (only if it
// covers the deal; the extra is refunded) or refunds it in full to the buyer's refund account.
import { first, all, run, insert } from '../lib/db.js';
import { randomToken } from '../lib/crypto.js';
import { formatNaira } from '../lib/money.js';
import { UserError, iso, getDeal, getOrder, logEvent, ledgerRow, settlesAt, fmtDate, trackUrl } from './common.js';
import { refreshDeal } from './deals.js';
import { markPaid, sendPendingTransfers, refundRows, refundAfterFee } from './orders.js';
import { alertPaymentReview } from './alerts.js';

const MAX_ACCOUNTS_PER_ORDER = 6;
const PAYABLE = ['awaiting_payment', 'cancelled'];

export const reviewList = (order) => {
  try { return JSON.parse(order?.payment_review || '[]') || []; } catch { return []; }
};
const reviewText = (list) => (list.length ? JSON.stringify(list) : null);

export const latestAccount = (ctx, orderId) =>
  first(ctx.env, 'SELECT * FROM transfer_accounts WHERE order_id = ? ORDER BY id DESC LIMIT 1', orderId);

// What the buyer's page shows.
export function accountView(ctx, a) {
  if (!a) return null;
  return {
    bank_name: a.bank_name,
    account_number: a.account_number,
    account_name: a.account_name,
    amount: a.amount,
    expires_at: a.expires_at,
    expired: new Date(a.expires_at) <= ctx.now(),
    status: a.status,
    // Test mode only: the simulator's pretend bank app, to "send" the money.
    // With an EscrowPay test key: EscrowPay's hosted test checkout, where the sandbox payment is made.
    test_bank_url: ctx.payments.name === 'mock' && ctx.config.testMode ? `${ctx.config.apiUrl}/mock/transfer/${encodeURIComponent(a.tx_ref)}`
      : ctx.payments.name === 'escrowpay' && ctx.payments.isTest ? (String(a.provider_ref || '').split('|')[2] || null) : null,
  };
}

// The order's current account number, or a new one when there's none or it has expired.
export async function openTransferAccount(ctx, order, { actor = 'buyer', notify = true } = {}) {
  if (!ctx.config.payByTransfer) throw new UserError('Bank transfer isn’t available right now. Please pay with card.', 503);
  if (!PAYABLE.includes(order.status)) throw new UserError('This order has already been paid or closed.', 409);
  if (reviewList(order).length) {
    throw new UserError('A payment for this order is being checked by TrustGap. Please don’t send any more money: we’ll contact you within 24 hours.', 409);
  }
  const deal = await refreshDeal(ctx, await getDeal(ctx, order.deal_id));
  if (deal.status !== 'open') throw new UserError('This order can no longer be paid. Ask the seller for a new link.', 410);

  const now = ctx.now();
  const latest = await latestAccount(ctx, order.id);
  if (latest && latest.status === 'open' && new Date(latest.expires_at) > now && latest.amount === order.amount) {
    if (order.pay_method !== 'transfer' || order.tx_ref !== latest.tx_ref) {
      await run(ctx.env, "UPDATE orders SET pay_method = 'transfer', tx_ref = ? WHERE id = ?", latest.tx_ref, order.id);
    }
    return latest;
  }
  const count = (await first(ctx.env, 'SELECT COUNT(*) n FROM transfer_accounts WHERE order_id = ?', order.id)).n;
  if (count >= MAX_ACCOUNTS_PER_ORDER) {
    throw new UserError(`This order has had too many account numbers. ${ctx.config.cardPayments ? 'Pay with card instead, or ask' : 'Ask'} the seller for a new link.`, 429);
  }

  const txRef = 'TGTX-' + randomToken(12);
  let acct;
  try {
    acct = await ctx.payments.createTransferAccount({ order, txRef });
  } catch (err) {
    console.error('transfer account failed', order.ref, err.message);
    // The real reason goes on the order (Admin → order timeline) and, in test mode, on the page too.
    await logEvent(ctx, order.id, actor, 'transfer_account_failed', { error: String(err.message).slice(0, 300) }).catch(() => {});
    const why = ctx.config.testMode ? ` (Test mode: ${String(err.message).slice(0, 240)})` : '';
    if (err.seller) throw new UserError(`The seller needs to finish verifying their account before this order can be paid. Please contact the seller.${why}`, 409);
    throw new UserError(err.locked ? err.message : `We couldn’t create an account number right now. Try again in a minute${ctx.config.cardPayments ? ', or pay with card' : ''}.${why}`, 503);
  }
  if (!acct?.accountNumber) throw new UserError(`We couldn’t create an account number right now. Try again in a minute${ctx.config.cardPayments ? ', or pay with card' : ''}.`, 503);

  const limit = new Date(now.getTime() + ctx.config.transferMinutes * 60_000);
  const expires = acct.expiresAt && acct.expiresAt < limit ? acct.expiresAt : limit;
  await insert(ctx.env, 'transfer_accounts', {
    order_id: order.id,
    tx_ref: txRef,
    bank_name: acct.bankName,
    account_number: acct.accountNumber,
    account_name: acct.accountName || ctx.config.transferAccountName,
    amount: order.amount,
    provider_ref: acct.providerRef,
    status: 'open',
    expires_at: iso(expires),
    created_at: iso(now),
  });
  // The newest attempt is the order's reference; a cancelled (timed-out) order is payable again.
  await run(ctx.env, `UPDATE orders SET tx_ref = ?, pay_method = 'transfer',
      status = CASE WHEN status = 'cancelled' THEN 'awaiting_payment' ELSE status END,
      closed_at = CASE WHEN status = 'cancelled' THEN NULL ELSE closed_at END
    WHERE id = ? AND status IN ('awaiting_payment', 'cancelled')`, txRef, order.id);
  await logEvent(ctx, order.id, actor, 'transfer_account_created', { bank: acct.bankName, last4: acct.accountNumber.slice(-4), expires_at: iso(expires) });
  const fresh = await first(ctx.env, 'SELECT * FROM transfer_accounts WHERE tx_ref = ?', txRef);
  if (notify) {
    await ctx.notify.send({
      orderId: order.id,
      event: 'transfer_account',
      phone: order.buyer_phone,
      sms: `TrustGap: to pay for order ${order.ref}, transfer exactly ${formatNaira(order.amount)} to ${fresh.bank_name} ${fresh.account_number} (${fresh.account_name}) before ${fmtDate(expires)}. This number is for this order only. Track: ${trackUrl(ctx, order)}`,
    });
  }
  return fresh;
}

// A payment that needs a person. `reason`: 'amount' (not the deal amount) or 'paid_twice'.
export async function flagPaymentReview(ctx, order, v, txRef, actor, reason) {
  for (let tries = 0; tries < 3; tries++) {
    const current = tries ? await getOrder(ctx, order.id) : order;
    const list = reviewList(current);
    if (list.some((r) => r.tx_ref === txRef)) return;
    const item = { tx_ref: txRef, reason, got: v.amount, expected: current.amount, currency: v.currency || 'NGN', provider_tx_id: v.providerTxId || null, at: iso(ctx.now()) };
    const claim = await run(ctx.env, "UPDATE orders SET payment_review = ? WHERE id = ? AND COALESCE(payment_review, '') = ?",
      reviewText([...list, item]), current.id, current.payment_review || '');
    if (claim.meta.changes !== 1) continue; // changed at the same moment: read it again
    await run(ctx.env, "UPDATE transfer_accounts SET status = 'review' WHERE tx_ref = ?", txRef);
    await logEvent(ctx, current.id, actor, 'payment_review', item);
    const where = `your ${current.refund_bank_name} account ending ${current.refund_account_last4}`;
    await ctx.notify.send({
      orderId: current.id,
      event: 'payment_review_buyer',
      phone: current.buyer_phone,
      email: current.buyer_email,
      sms: reason === 'paid_twice'
        ? `TrustGap: order ${current.ref} was already paid, so the extra ${formatNaira(v.amount)} you sent will be refunded to ${where}. TrustGap will confirm within 24 hours.`
        : `TrustGap: we received ${formatNaira(v.amount)} for order ${current.ref}, but this deal is ${formatNaira(current.amount)}, so the payment has not gone through. Please don’t send any more money. TrustGap will contact you within 24 hours and refund ${where} if needed. Track: ${trackUrl(ctx, current)}`,
      emailSubject: `About your payment for order ${current.ref}`,
    });
    await alertPaymentReview(ctx, current, item);
    return;
  }
}

// Admin / Customer Relations Admin: settle one payment on the review list.
//   accept: the payment covers the deal (any extra is refunded) → the order is paid as normal.
//   refund: the whole amount goes back to the buyer's refund account; an unpaid order stays payable.
export async function resolvePaymentReview(ctx, orderId, { tx_ref: txRef, action }, who) {
  const order = await getOrder(ctx, orderId);
  if (!order) throw new UserError('Order not found.', 404);
  const list = reviewList(order);
  const item = list.find((r) => r.tx_ref === txRef);
  if (!item) throw new UserError('That payment has already been handled.', 409);
  const rest = list.filter((r) => r !== item);

  if (action === 'accept') {
    if (item.reason !== 'amount' || item.currency !== 'NGN' || item.got < order.amount) {
      throw new UserError('Only a payment that covers the full deal amount can be accepted. Refund this one instead.');
    }
    if (!PAYABLE.includes(order.status)) throw new UserError('This order is already paid. Refund this payment instead.', 409);
    const v = { status: 'successful', amount: item.got, currency: 'NGN', providerTxId: item.provider_tx_id };
    const paid = await markPaid(ctx, order, v, who, { txRef, extra: item.got - order.amount, review: reviewText(rest) });
    if (paid.status === 'awaiting_payment' || paid.status === 'cancelled') throw new UserError('The order changed while you were looking. Reload and try again.', 409);
    // Another order had already paid for this deal: that payment was refunded in full instead.
    if (paid.status === 'duplicate_refunded') await run(ctx.env, 'UPDATE orders SET payment_review = ? WHERE id = ?', reviewText(rest), order.id);
    return { order: paid, action };
  }

  if (action !== 'refund') throw new UserError('Choose accept or refund.');
  const claim = await run(ctx.env, 'UPDATE orders SET payment_review = ? WHERE id = ? AND payment_review = ?', reviewText(rest), order.id, order.payment_review);
  if (claim.meta.changes !== 1) throw new UserError('That payment has already been handled.', 409);
  const settles = iso(settlesAt(ctx, ctx.now()));
  await insert(ctx.env, 'ledger', ledgerRow(ctx, order.id, 'collected', item.got, 'buyer', 'success'));
  for (const row of refundRows(ctx, order.id, item.got, settles)) await insert(ctx.env, 'ledger', row);
  await run(ctx.env, "UPDATE transfer_accounts SET status = 'refunded' WHERE tx_ref = ?", txRef);
  await logEvent(ctx, order.id, who, 'payment_review_refunded', { tx_ref: txRef, amount: item.got });
  await sendPendingTransfers(ctx, order.id);
  await ctx.notify.send({
    orderId: order.id,
    event: 'payment_review_refund',
    phone: order.buyer_phone,
    email: order.buyer_email,
    sms: `TrustGap: your payment of ${formatNaira(item.got)} for order ${order.ref} is being refunded${(() => { const net = refundAfterFee(ctx, item.got); return net < item.got ? ` (${formatNaira(net)} after the ${formatNaira(item.got - net)} transfer fee)` : ''; })()} to your ${order.refund_bank_name} account ending ${order.refund_account_last4}.${PAYABLE.includes(order.status) ? ` To go ahead with the deal, pay exactly ${formatNaira(order.amount)} from your tracking page: ${trackUrl(ctx, order)}` : ''}`,
    emailSubject: `Refund for order ${order.ref}`,
  });
  return { order: await getOrder(ctx, order.id), action };
}

// The timers: money can reach an account number shortly after it expires, and a webhook can be
// missed. Recently expired (and still open) accounts are checked with the provider for a while.
export async function sweepTransferAccounts(ctx, confirm) {
  const now = ctx.now();
  const since = iso(new Date(now.getTime() - 3 * 3600_000));
  let checked = 0;
  for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE status = 'open' AND expires_at <= ? AND expires_at > ? ORDER BY id LIMIT 20", iso(now), since)) {
    try {
      await confirm(ctx, a.tx_ref, 'system');
      checked++;
    } catch (err) {
      console.error('transfer account check failed', a.tx_ref, err.message);
    }
  }
  return checked;
}
