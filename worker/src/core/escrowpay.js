// EscrowPay's webhooks (POST /webhooks/escrowpay). Each one is signed (EscrowPay-Signature, checked
// against the raw body), recorded once by its event id (EscrowPay delivers "at least once"), and is
// only a hint: payments, releases and refunds are always re-read from EscrowPay's API before anything
// changes (core/orders.js → confirmPayment and settleTransfer).
import { all, first, run } from '../lib/db.js';
import { verifyEscrowPaySignature, pick } from '../providers/escrowpay/client.js';
import { normalisePhone, iso, logEvent } from './common.js';
import { confirmPayment, settleTransfer } from './orders.js';
import { confirmDebtPayment } from './debts.js';

const FUNDING = new Set(['transaction.funded', 'transaction.partially_funded', 'transaction.overpaid', 'payment_account.funded', 'charge.succeeded']);
const MONEY_OUT = /^(release|refund|payout)\.(completed|failed|succeeded|reversed|requires_action)$/;
const NEEDS_A_PERSON = new Set(['administrative_hold.applied', 'reconciliation.issue_detected']);

export async function escrowPayWebhook(ctx, request, raw) {
  if (ctx.payments.name !== 'escrowpay') return new Response('not in use', { status: 404 });
  if (!(await verifyEscrowPaySignature(ctx.env, request.headers.get('EscrowPay-Signature'), raw, ctx.now().getTime()))) {
    return new Response('unauthorized', { status: 401 });
  }
  let event;
  try { event = JSON.parse(raw); } catch { return new Response('bad body', { status: 400 }); }
  const id = String(request.headers.get('EscrowPay-Event-Id') || event.id || '').slice(0, 120);
  const type = String(event.type || '');
  if (!id || !type) return new Response('bad body', { status: 400 });

  await run(ctx.env, `INSERT INTO escrowpay_events (id, type, object_id, delivery_id, received_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING`, id, type, event.object_id || null, request.headers.get('EscrowPay-Delivery-Id') || null, iso(ctx.now()));
  const seen = await first(ctx.env, 'SELECT processed_at FROM escrowpay_events WHERE id = ?', id);
  if (seen?.processed_at) return new Response('ok (already handled)');

  try {
    await handle(ctx, type, event);
    await run(ctx.env, 'UPDATE escrowpay_events SET processed_at = ?, error = NULL WHERE id = ?', iso(ctx.now()), id);
    return new Response('ok');
  } catch (err) {
    // Not marked handled: EscrowPay sends it again, and the timers re-check meanwhile.
    console.error('EscrowPay webhook failed', type, id, err);
    await run(ctx.env, 'UPDATE escrowpay_events SET error = ? WHERE id = ?', String(err.message).slice(0, 300), id);
    return new Response('retry', { status: 500 });
  }
}

async function handle(ctx, type, event) {
  const data = event.data || {};
  const object = pick(data, 'object') || data;
  if (FUNDING.has(type)) {
    const txnId = pick(object, 'transaction_id', 'transaction.id') || (String(event.object_id || '').startsWith('TXN') ? event.object_id : null)
      || pick(object, 'id');
    const order = txnId && (await first(ctx.env, 'SELECT * FROM orders WHERE escrow_txn_id = ?', String(txnId)));
    if (!order) {
      // A seller settling what they owe (core/debts.js).
      const debt = txnId && (await first(ctx.env, 'SELECT tx_ref FROM debt_payments WHERE escrow_txn_id = ?', String(txnId)));
      if (debt) await confirmDebtPayment(ctx, debt.tx_ref);
      return;
    }
    // Every account number still open for this order: confirmPayment reads what reached each one.
    for (const a of await all(ctx.env, "SELECT tx_ref FROM transfer_accounts WHERE order_id = ? AND status = 'open' ORDER BY id", order.id)) {
      await confirmPayment(ctx, a.tx_ref, 'webhook');
    }
    return;
  }
  const out = type.match(MONEY_OUT);
  if (out) {
    const objectId = String(event.object_id || pick(object, 'id') || '');
    const key = String(pick(object, 'idempotency_key', 'reference', 'external_reference') || '');
    if (objectId) await settleTransfer(ctx, { providerRef: `${out[1]}:${objectId}` });
    if (key.startsWith('TGT-')) await settleTransfer(ctx, { reference: key });
    // A bank sent money back after it was paid out: the ledger retries it, and a person is told.
    if (out[2] !== 'reversed') return;
  }
  // Any reversal (a buyer's payment pulled back after it counted, a payout or refund returned by the
  // bank) and EscrowPay's holds: a person checks it.
  if (NEEDS_A_PERSON.has(type) || /\.reversed$/.test(type)) {
    const txnId = pick(object, 'transaction_id', 'transaction.id') || event.object_id;
    const order = txnId && (await first(ctx.env, 'SELECT * FROM orders WHERE escrow_txn_id = ?', String(txnId)));
    if (order) await logEvent(ctx, order.id, 'escrowpay', type.replace('.', '_'), { reason: pick(object, 'reason', 'description') || null });
    const phone = ctx.config.adminAlertPhone ? normalisePhone(ctx.config.adminAlertPhone) : null;
    if (phone) {
      await ctx.notify.send({
        orderId: order?.id || null,
        event: 'staff_alert_escrowpay',
        phone,
        sms: `TrustGap alert: EscrowPay reported "${type}"${order ? ` on order ${order.ref}` : ''}. Check it in the EscrowPay dashboard${order ? ` and ${ctx.config.siteUrl}/admin/order.html?id=${order.id}` : ''}.`,
      });
    }
  }
}
