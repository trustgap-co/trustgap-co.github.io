import { runSequence } from './sequence.js';
import { all, run } from '../lib/db.js';
import { deliver } from '../providers/notify/make.js';
import { confirmPayment, releaseToSeller, openDispute, sendTransfer, settleTransfer, syncCourierStatus } from './orders.js';
import { iso, logEvent, transition } from './common.js';
import { syncReturnStatus } from './returns.js';
import { clearOldLimits } from '../lib/limits.js';
import { sweepTransferAccounts } from './transfers.js';
import { sendQueued } from './announcements.js';
import { sweepDebtPayments } from './debts.js';
import { clearOldQuestions } from '../assistant/assistant.js';
import { movePhotosToR2, photoKeys, dropUnusedPhotos } from '../lib/photo-store.js';

// Runs on the Cloudflare cron trigger (every 5 minutes) and from the admin "Run timers now" button.
export async function runJobs(ctx) {
  const now = iso(ctx.now());
  const result = { expired: 0, cancelled: 0, released: 0, notShipped: 0, couriersChecked: 0, transfersSent: 0, transfersChecked: 0, resent: 0, errors: [] };
  // Each step on its own: one that fails (a provider down, a Cloudflare limit) is logged and the rest
  // still run, every 5 minutes.
  const step = async (name, fn) => {
    try { await fn(); } catch (err) { console.error('timer step failed', name, err.message); result.errors.push(`${name}: ${err.message}`); }
  };

  // Announcements and the early-access email sequence first, so a big send keeps moving even when a
  // later step fails.
  await step('sequence', async () => { result.sequenceQueued = await runSequence(ctx); });
  await step('announcements', async () => { result.announcementsSent = await sendQueued(ctx); });

  await step('expire links', async () => {

  result.expired = (await run(ctx.env, "UPDATE deals SET status = 'expired' WHERE status = 'open' AND expires_at <= ?", now)).meta.changes;
  });

  // Photos of links nobody paid are deleted 30 days after the link was made, to keep the database
  // small. Paid deals keep theirs: they are evidence. (A revised link already has its own copy.)
  await step('photos', async () => {
  const photoCutoff = iso(new Date(ctx.now().getTime() - 30 * 24 * 3600_000));
  const unpaidPhotos = `deal_photos WHERE deal_id IN (
    SELECT d.id FROM deals d WHERE d.status IN ('expired', 'cancelled', 'replaced') AND d.created_at <= ?
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.deal_id = d.id AND o.status NOT IN ('awaiting_payment', 'cancelled')))`;
  const goneKeys = await photoKeys(ctx.env, `SELECT sha256, in_r2 FROM ${unpaidPhotos}`, photoCutoff);
  result.photosDeleted = (await run(ctx.env, `DELETE FROM ${unpaidPhotos}`, photoCutoff)).meta.changes;
  // With an R2 bucket (PHOTOS): delete those pictures there too, and move a few more out of D1.
  result.photosDroppedFromR2 = await dropUnusedPhotos(ctx.env, goneKeys);
  result.photosMovedToR2 = await movePhotosToR2(ctx.env);
  });

  // Abandoned checkouts: check with the provider one last time (they may have paid late), then cancel.
  await step('abandoned checkouts', async () => {
  const staleBefore = iso(new Date(ctx.now().getTime() - ctx.config.paymentTimeoutMinutes * 2 * 60_000));
  // Orders with a payment under review wait for a person; an unexpired account number keeps the order open.
  for (const o of await all(ctx.env, `SELECT * FROM orders o WHERE status = 'awaiting_payment' AND created_at <= ? AND payment_review IS NULL
      AND NOT EXISTS (SELECT 1 FROM transfer_accounts a WHERE a.order_id = o.id AND a.status = 'open' AND a.expires_at > ?) LIMIT 50`, staleBefore, now)) {
    let fresh = await confirmPayment(ctx, o.tx_ref, 'system');
    // Money can reach any of the order's account numbers, not only the newest.
    for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE order_id = ? AND status = 'open' AND tx_ref != ?", o.id, o.tx_ref)) {
      fresh = (await confirmPayment(ctx, a.tx_ref, 'system')) || fresh;
    }
    if (fresh.status === 'awaiting_payment' && !fresh.payment_review && (await transition(ctx, o.id, ['awaiting_payment'], { status: 'cancelled', closed_at: now }))) {
      await logEvent(ctx, o.id, 'system', 'checkout_abandoned');
      result.cancelled++;
    }
  }
  });

  // Bank transfer account numbers that expired in the last few hours: late money is still matched.
  await step('transfer accounts', async () => { result.transferAccountsChecked = await sweepTransferAccounts(ctx, confirmPayment); });

  // EscrowPay: once that late-money window (3 hours) has passed, a timed-out order's transaction is
  // cancelled at EscrowPay (a new one is made if the buyer comes back). Tried for a day, then left.
  if (ctx.payments.cancelUnpaid) await step('cancel unpaid', async () => {
    const t = ctx.now().getTime();
    for (const o of await all(ctx.env, `SELECT * FROM orders WHERE status = 'cancelled' AND escrow_txn_id IS NOT NULL AND paid_at IS NULL
        AND closed_at <= ? AND closed_at > ? LIMIT 20`, iso(new Date(t - 3 * 3600_000)), iso(new Date(t - 27 * 3600_000)))) {
      if (await ctx.payments.cancelUnpaid(o)) await logEvent(ctx, o.id, 'system', 'escrowpay_cancelled');
    }
  });
  // Sellers paying what they owe by bank transfer: a missed notification is caught here.
  await step('debt payments', async () => { result.debtPaymentsChecked = await sweepDebtPayments(ctx); });

  await step('auto release', async () => {
  for (const o of await all(ctx.env, "SELECT * FROM orders WHERE status = 'delivered' AND inspection_ends_at <= ? LIMIT 50", now)) {
    if (await releaseToSeller(ctx, o, 'auto_released')) result.released++;
  }
  });

  // Delivery never confirmed (no PIN given, e.g. the seller's own rider never finished): after
  // DELIVERY_OVERDUE_DAYS from dispatch the order goes to the team as "not received". The money stays
  // held; nothing is released or refunded until they decide.
  await step('overdue deliveries', async () => {
  const overdueSince = iso(new Date(ctx.now().getTime() - ctx.config.deliveryOverdueDays * 86_400_000));
  for (const o of await all(ctx.env, "SELECT * FROM orders WHERE status = 'shipping' AND COALESCE(dispatched_at, ship_by) <= ? LIMIT 50", overdueSince)) {
    try {
      await openDispute(ctx, o, { by: 'system', category: 'not_delivered', description: `Delivery wasn’t confirmed within ${ctx.config.deliveryOverdueDays} days of dispatch.` });
      result.deliveryOverdue = (result.deliveryOverdue || 0) + 1;
    } catch (err) {
      console.error('overdue delivery', o.ref, err.message);
    }
  }
  });

  await step('not shipped', async () => {
  for (const o of await all(ctx.env, "SELECT * FROM orders WHERE status = 'paid' AND ship_by <= ? LIMIT 50", now)) {
    await openDispute(ctx, o, { by: 'system', category: 'not_shipped', description: 'The seller did not book pickup within the agreed time.' });
    result.notShipped++;
  }
  });

  // Parcels with the courier (Fez): read their status, in case a webhook was missed. Includes refused
  // parcels the courier is still carrying back on the original order (order under review, door return open).
  await step('courier status', async () => {
  for (const o of await all(ctx.env, `SELECT * FROM orders o WHERE o.courier = ? AND o.delivery_ref IS NOT NULL AND (o.status = 'shipping'
      OR (o.status = 'disputed' AND EXISTS (SELECT 1 FROM returns r WHERE r.order_id = o.id AND r.kind = 'door' AND r.status = 'with_rider'))) LIMIT 30`, ctx.logistics.name)) {
    try {
      if (await syncCourierStatus(ctx, o)) result.couriersChecked++;
    } catch (err) {
      console.error('courier status check failed', o.ref, err.message);
    }
  }

  // Returns travelling with the courier (Fez): the seller giving their PIN marks them delivered.
  for (const ret of await all(ctx.env, "SELECT * FROM returns WHERE kind = 'pickup' AND courier = ? AND delivery_ref IS NOT NULL AND status IN ('booked', 'picked_up', 'out_for_delivery', 'attempt_failed') LIMIT 30", ctx.logistics.name)) {
    try {
      if (await syncReturnStatus(ctx, ret)) result.couriersChecked++;
    } catch (err) {
      console.error('return status check failed', ret.id, err.message);
    }
  }
  });

  // Payouts and refunds that are now due (after settlement), plus retries of unknown/failed ones.
  await step('payouts', async () => {
  for (const l of await all(
    ctx.env,
    `SELECT id FROM ledger WHERE kind IN ('seller_payout', 'buyer_refund') AND status IN ('pending', 'unknown', 'failed')
     AND (not_before IS NULL OR not_before <= ?) LIMIT 50`,
    now,
  )) {
    await sendTransfer(ctx, l.id);
    result.transfersSent++;
  }
  });

  // Transfers Flutterwave accepted but hasn't confirmed after 30 minutes: ask for their final status
  // (covers a missed webhook).
  await step('transfer status', async () => {
  const checkBefore = iso(new Date(ctx.now().getTime() - 30 * 60_000));
  for (const l of await all(ctx.env, "SELECT transfer_ref, provider_ref FROM ledger WHERE status = 'submitted' AND created_at <= ? LIMIT 50", checkBefore)) {
    await settleTransfer(ctx, { reference: l.transfer_ref, providerRef: l.provider_ref });
    result.transfersChecked++;
  }
  });

  // Messages Make.com didn't accept: retry up to 5 times.
  await step('retry messages', async () => {
  for (const m of await all(ctx.env, "SELECT id FROM outbox WHERE status = 'failed' AND attempts < 5 LIMIT 50")) {
    await deliver(ctx, m.id);
    result.resent++;
  }
  });

  await step('clean up', async () => {
  await clearOldLimits(ctx);
  await clearOldQuestions(ctx);
  const dayAgo = iso(new Date(ctx.now().getTime() - 86_400_000));
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    ctx.env.DB.prepare('DELETE FROM otps WHERE created_at < ?').bind(dayAgo),
  ]);
  });
  if (!result.errors.length) delete result.errors;
  return result;
}
