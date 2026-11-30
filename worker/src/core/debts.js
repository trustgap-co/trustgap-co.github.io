// Seller debts from disputes (e.g. twice the delivery fee when the seller was at fault). They are still
// taken from the seller's next payout, but the seller can also pay straight away: on the card payment
// page (Flutterwave), or with EscrowPay by bank transfer to an account number for that payment only.
import { all, first, insert, stmt } from '../lib/db.js';
import { randomToken } from '../lib/crypto.js';
import { formatNaira } from '../lib/money.js';
import { UserError, iso, getSeller, ledgerRow } from './common.js';

export const isDebtRef = (txRef) => String(txRef || '').startsWith('TGD-');

// Opens a payment page for exactly what the seller owes now.
export async function startDebtPayment(ctx, seller) {
  if (!(seller.amount_owed > 0)) throw new UserError('You don’t owe anything.');
  if (ctx.payments.createDebtPayment) return debtTransfer(ctx, seller);
  if (!ctx.config.cardPayments) {
    throw new UserError(`To settle ${formatNaira(seller.amount_owed)} now, contact TrustGap support for the account to pay into. Otherwise it is taken from your next payout.`, 409);
  }
  const txRef = 'TGD-' + randomToken(12);
  const id = await insert(ctx.env, 'debt_payments', {
    seller_id: seller.id, amount: seller.amount_owed, tx_ref: txRef, status: 'pending', created_at: iso(ctx.now()),
  });
  // The payment providers take an order-like record; the seller is the payer here.
  const { url } = await ctx.payments.createCheckout({
    order: { tx_ref: txRef, amount: seller.amount_owed, ref: `DEBT-${id}`, buyer_email: seller.email, buyer_phone: seller.phone, buyer_name: seller.full_name },
    title: 'Settle your TrustGap balance',
  });
  return { payment_url: url, amount: seller.amount_owed };
}

// With EscrowPay: an account number for this payment (the same one again while it's still open and
// for the same amount). The seller pays a little more than they owe: EscrowPay's fee on money in.
async function debtTransfer(ctx, seller) {
  const now = ctx.now();
  const open = await first(ctx.env, `SELECT * FROM debt_payments WHERE seller_id = ? AND status = 'pending' AND escrow_txn_id IS NOT NULL
    AND amount = ? AND expires_at > ? ORDER BY id DESC LIMIT 1`, seller.id, seller.amount_owed, iso(new Date(now.getTime() + 5 * 60_000)));
  if (open) return { transfer: debtView(ctx, open) };
  const txRef = 'TGD-' + randomToken(12);
  let p;
  try {
    p = await ctx.payments.createDebtPayment({ seller, txRef, owed: seller.amount_owed });
  } catch (err) {
    console.error('debt payment account failed', seller.id, err.message);
    if (err.seller) throw new UserError(err.message, 409);
    throw new UserError(`We couldn’t create an account number right now. Try again in a minute.${ctx.config.testMode ? ` (Test mode: ${err.message})` : ''}`, 503);
  }
  if (!p.accountNumber) throw new UserError('We couldn’t create an account number right now. Try again in a minute.', 503);
  const limit = new Date(now.getTime() + ctx.config.transferMinutes * 60_000);
  const expires = p.expiresAt && p.expiresAt < limit ? p.expiresAt : limit;
  const id = await insert(ctx.env, 'debt_payments', {
    seller_id: seller.id, amount: seller.amount_owed, tx_ref: txRef, status: 'pending', created_at: iso(now),
    escrow_txn_id: p.txnId, charge: p.charge, bank_name: p.bankName, account_number: p.accountNumber,
    account_name: p.accountName, expires_at: iso(expires), test_url: p.hosted || null,
  });
  return { transfer: debtView(ctx, await first(ctx.env, 'SELECT * FROM debt_payments WHERE id = ?', id)) };
}

// What the seller's dashboard shows for a bank-transfer debt payment.
export function debtView(ctx, d) {
  return {
    tx_ref: d.tx_ref,
    owed: d.amount,
    amount: d.charge || d.amount,
    fee: (d.charge || d.amount) - d.amount,
    bank_name: d.bank_name,
    account_number: d.account_number,
    account_name: d.account_name,
    expires_at: d.expires_at,
    status: d.status,
    test_url: ctx.payments.isTest ? d.test_url || null : null,
  };
}

// The seller's "I've sent the money", and the timer: bank-transfer debt payments from the last day.
export async function checkDebtPayment(ctx, seller, txRef) {
  const row = await first(ctx.env, 'SELECT * FROM debt_payments WHERE tx_ref = ? AND seller_id = ?', String(txRef || ''), seller.id);
  if (!row) throw new UserError('Payment not found.', 404);
  const done = await confirmDebtPayment(ctx, row.tx_ref);
  return { status: done?.status || row.status, owed: (await getSeller(ctx, seller.id)).amount_owed };
}
export async function sweepDebtPayments(ctx) {
  if (!ctx.payments.checkDebtPayment) return 0;
  const since = iso(new Date(ctx.now().getTime() - 24 * 3600_000));
  let checked = 0;
  for (const d of await all(ctx.env, "SELECT tx_ref FROM debt_payments WHERE status = 'pending' AND escrow_txn_id IS NOT NULL AND created_at > ? LIMIT 20", since)) {
    try {
      await confirmDebtPayment(ctx, d.tx_ref);
      checked++;
    } catch (err) {
      console.error('debt payment check failed', d.tx_ref, err.message);
    }
  }
  return checked;
}

// Called from the payment redirect and the webhook. Safe to call any number of times, in any order:
// the payment is checked with the provider, and the balance is reduced exactly once.
export async function confirmDebtPayment(ctx, txRef) {
  const row = await first(ctx.env, 'SELECT * FROM debt_payments WHERE tx_ref = ?', txRef);
  if (!row) return null;
  if (row.status !== 'pending') return row;
  const v = row.escrow_txn_id ? await ctx.payments.checkDebtPayment(row) : await ctx.payments.verify(txRef);
  if (v.status === 'failed') {
    await stmt(ctx.env, "UPDATE debt_payments SET status = 'failed' WHERE id = ? AND status = 'pending'", row.id).run();
    return { ...row, status: 'failed' };
  }
  if (v.status !== 'successful') return row;
  if (v.currency !== 'NGN' || v.amount < row.amount) {
    await stmt(ctx.env, "UPDATE debt_payments SET status = 'amount_mismatch', provider_tx_id = ? WHERE id = ? AND status = 'pending'", v.providerTxId, row.id).run();
    console.error('debt payment amount mismatch', txRef, v.amount, row.amount);
    return { ...row, status: 'amount_mismatch' };
  }
  const nonce = randomToken(12);
  const [won] = await ctx.env.DB.batch([
    stmt(ctx.env, "UPDATE debt_payments SET status = 'paid', paid_at = ?, provider_tx_id = ?, confirm_nonce = ? WHERE id = ? AND status = 'pending'",
      iso(ctx.now()), v.providerTxId, nonce, row.id),
    stmt(ctx.env, `UPDATE sellers SET amount_owed = MAX(0, amount_owed - ?) WHERE id = ?
      AND EXISTS (SELECT 1 FROM debt_payments WHERE id = ? AND confirm_nonce = ?)`, row.amount, row.seller_id, row.id, nonce),
  ]);
  if (won.meta.changes === 1) {
    // In the ledger with the other debts recovered (no order: the seller paid it in).
    await insert(ctx.env, 'ledger', ledgerRow(ctx, null, 'debt_recovered', row.amount, 'seller', 'success'));
  }
  if (won.meta.changes === 1) {
    const seller = await getSeller(ctx, row.seller_id);
    await ctx.notify.send({
      event: 'debt_paid', phone: seller.phone, email: seller.email,
      sms: `TrustGap: we received ${formatNaira(row.amount)}. ${seller.amount_owed > 0 ? `You still owe ${formatNaira(seller.amount_owed)}.` : 'Your balance is cleared. You can create links again.'}`,
    });
  }
  return first(ctx.env, 'SELECT * FROM debt_payments WHERE id = ?', row.id);
}
