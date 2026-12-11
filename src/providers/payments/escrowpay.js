// EscrowPay adapter (PAYMENT_PROVIDER = escrowpay). The buyer's money is held at EscrowPay's partner
// bank (Rubies MFB), never in TrustGap's own account, until TrustGap instructs a release or a refund.
//
// How TrustGap's flow maps onto EscrowPay:
//   order placed      → the buyer is a verified EscrowPay party (NIN or BVN, once: core/buyers.js)
//   first account no. → one EscrowPay transaction per order (buyer pays, seller receives), created and
//                       activated, then a temporary payment account for this attempt's exact amount
//   payment confirmed → the funding records of that payment account (never the webhook's word)
//   seller paid       → a release of what is held into TrustGap's EscrowPay wallet (EscrowPay keeps
//                       TrustGap's share there as marketplace commission), then a payout of the
//                       seller's amount from the wallet to the seller's verified bank account
//   buyer refunded    → a refund from the held money back to the buyer's transfer; where EscrowPay
//                       can't do that yet (live, at first), a release and a payout to the buyer's
//                       refund account instead
//   seller owes       → the seller pays into an account number of their own (an EscrowPay transaction
//                       whose whole amount goes to TrustGap's wallet), or it is kept from a payout
// Bank transfer only: EscrowPay has no card checkout. Transactions are created with payout_preference
// retain_in_wallet: EscrowPay never pays anyone by itself, so nothing is paid twice.
//
// Every money-moving call carries an Idempotency-Key from the TrustGap reference of that action (a
// payout's TGT-<row>-<attempt>), so a retry after a timeout can never release, refund or pay twice.
import { first, run } from '../../lib/db.js';
import { NIGERIAN_BANKS, NIP_CODES } from './banks.js';
import { createEscrowPayClient, pick, list, keyKind } from '../escrowpay/client.js';

const FUNDED = new Set(['verified', 'succeeded', 'successful', 'success', 'completed', 'complete', 'confirmed', 'settled', 'received', 'credited', 'funded', 'held', 'in_escrow']);
const FAILED = new Set(['failed', 'reversed', 'cancelled', 'canceled', 'rejected', 'declined', 'expired', 'returned']);
const DONE = new Set(['completed', 'complete', 'succeeded', 'successful', 'success', 'paid', 'settled', 'processed']);
// A payout or refund EscrowPay couldn't complete (it can be tried again; TrustGap makes a new attempt).
const NOT_PAID = new Set([...FAILED, 'requires_action']);

const lower = (v) => String(v || '').trim().toLowerCase();
const minor = (v) => (v === undefined || v === null || v === '' ? null : Math.round(Number(v)));

// EscrowPay's bank list, kept for an hour on the Worker's environment (shared by every request it serves).
export const BANK_CACHE = Symbol.for('trustgap.escrowpay.banks');
// TrustGap's EscrowPay wallet id (one per environment), kept the same way.
export const WALLET_CACHE = Symbol.for('trustgap.escrowpay.wallet');

// Idempotency-Keys must be 16 to 255 characters.
const idemKey = (...parts) => `trustgap-${parts.join('-')}`.slice(0, 255);

// What a seller pays to settle `owed`, so that after EscrowPay's fee on money in TrustGap receives it all.
export function debtCharge(owed) {
  let charge = Math.ceil((owed + 15_000) / 0.985 / 100) * 100;
  while (charge - escrowPayFee(charge) < owed) charge += 100;
  return charge;
}

// EscrowPay's party for a seller, and the payout account (PAC_…) for the seller's current bank account.
// A new payout account is made when the seller changes their bank details.
// The seller's bank code as EscrowPay knows it: as saved, or translated from the older CBN code.
// null when EscrowPay doesn't list it either way (the seller chooses their bank again).
export function escrowPayBankCode(code, banks) {
  const listed = (c) => banks.some((b) => b.code === c);
  if (listed(code)) return code;
  return NIP_CODES[code] && listed(NIP_CODES[code]) ? NIP_CODES[code] : null;
}

export async function sellerPayoutAccount(ctx, client, seller) {
  if (!seller.escrow_party_id) {
    throw Object.assign(new Error('This seller hasn’t been verified with TrustGap’s payment partner yet. They need to verify their identity again in Settings.'), { definite: true, seller: true });
  }
  if (seller.escrow_payout_account_id && seller.escrow_payout_account_for === `${seller.payout_bank_code}:${seller.payout_account_number}`) {
    return seller.escrow_payout_account_id;
  }
  if (!seller.payout_verified_at) throw Object.assign(new Error('This seller has no verified payout account.'), { definite: true, seller: true });
  const banks = await ctx.payments.listBanks();
  const bankCode = escrowPayBankCode(seller.payout_bank_code, banks);
  if (!bankCode) {
    throw Object.assign(new Error(`EscrowPay doesn’t recognise the seller’s bank (${seller.payout_bank_name}, code ${seller.payout_bank_code}). The seller must choose their bank again in Settings.`), { definite: true, seller: true });
  }
  // Test key only: EscrowPay's sandbox names a test account after its last 4 digits ("SIMULATED ACCOUNT
  // 8908") and accepts it only for the test NIN with the same last 4 (…8908). Use that account at
  // EscrowPay, whatever number was typed, so sandbox testing isn't blocked by made-up data. Never with
  // a live key: real accounts are always checked against the real verified name.
  const sandboxAccount = client.isTest && seller.id_type === 'nin' && /^\d{4}$/.test(seller.id_last4 || '')
    && !String(seller.payout_account_number).endsWith(seller.id_last4) ? `000000${seller.id_last4}` : null;
  const accountNumber = sandboxAccount || seller.payout_account_number;
  let created;
  try {
    created = await client.createPayoutAccount({
      owner_type: 'party',
      owner_id: seller.escrow_party_id,
      bank_code: bankCode,
      account_number: accountNumber,
      is_default: true,
    }, `tg-seller-${seller.id}-pac-${bankCode}-${accountNumber}`);
  } catch (err) {
    // EscrowPay refuses a payout account that isn't in the verified seller's name: the seller must fix it.
    if (err.definite && /account_name_mismatch|destination_invalid|name does not match|could not be resolved/i.test(`${err.code} ${err.message}`)) {
      throw Object.assign(new Error(`EscrowPay refused the seller’s payout account: ${err.message.replace(/^EscrowPay [A-Z]+ \S+ failed \(\d+\): /, '')}`), { definite: true, seller: true });
    }
    throw err;
  }
  const id = pick(created, 'id', 'payout_account_id', 'payout_account.id');
  if (!id) throw Object.assign(new Error('EscrowPay created the payout account but returned no id.'), { definite: true });
  const status = lower(pick(created, 'status', 'verification_status'));
  if (!['verified', 'active'].includes(status)) {
    try { await client.verifyPayoutAccount(id); } catch (err) { console.warn('EscrowPay payout account verify', err.message); }
  }
  await run(ctx.env, 'UPDATE sellers SET escrow_payout_account_id = ?, escrow_payout_account_for = ?, payout_bank_code = ? WHERE id = ?',
    String(id), `${bankCode}:${seller.payout_account_number}`, bankCode, seller.id);
  return String(id);
}

// EscrowPay's own fee on money in, from its price list: 1.5% of the first ₦250,000, 1.25% above, plus
// ₦150. With the fee payer set to "business" (see SETUP), it comes out of the held money.
export function escrowPayFee(amount) {
  const tier = 25_000_000;
  return Math.ceil(Math.min(amount, tier) * 0.015 + Math.max(0, amount - tier) * 0.0125) + 15_000;
}

// TrustGap's share as EscrowPay's marketplace commission. Checked in the sandbox (28 Nov 2026):
//   - EscrowPay takes its own fee when the money arrives, so the transaction holds amount − fee;
//   - the commission is taken out of each RELEASE (release ₦45,000 at 7.96% → seller ₦41,418,
//     TrustGap ₦3,582), and it can only be set when the transaction is created.
// So the rate is TrustGap's share of the HELD money, (held − seller's amount) ÷ held, rounded down
// (the seller gets at most a few naira more, never less), and a payout releases enough for the seller
// to receive their full amount after the commission (see grossRelease). ESCROWPAY_COMMISSION = off
// sends none: then releases are exactly the seller's amount and TrustGap's share stays held.
export function commissionBps(env, order) {
  if (lower(env.ESCROWPAY_COMMISSION) === 'off' || !(order.amount > 0)) return null;
  const held = order.amount - escrowPayFee(order.amount);
  const share = held - order.seller_payout;
  return share > 0 && held > 0 ? Math.floor((share * 10_000) / held) : 0;
}

// How much to release so the seller receives `net` after the commission, never more than is held.
// The seller's full payout on an order with nothing released or refunded yet releases everything held.
export function grossRelease(net, bps, { remaining, untouched, fullPayout }) {
  if (!bps) return Math.min(net, remaining);
  if (fullPayout && untouched) return remaining;
  return Math.min(remaining, Math.ceil(((net + 1) * 10_000) / (10_000 - bps)));
}

export function createEscrowPayPayments(ctx) {
  const { env, config } = ctx;
  const client = createEscrowPayClient(env);
  const { isTest } = client;
  const key = String(env.ESCROWPAY_API_KEY || '').trim();
  const kind = keyKind(key);
  const blocked = isTest ? null
    : kind === 'publishable'
      ? 'ESCROWPAY_API_KEY is a publishable key (pk_…). Use the secret key (sk_test_… while testing) from the EscrowPay dashboard → Developers → API keys.'
    : kind !== 'live'
      ? 'ESCROWPAY_API_KEY doesn’t look like an EscrowPay secret key (it should start with sk_test_ or sk_live_). Copy it from the EscrowPay dashboard → Developers → API keys, with no spaces or quotes around it.'
      : String(env.ALLOW_LIVE_PAYMENTS).trim() !== 'true'
        ? 'A live EscrowPay key is set, but live payments are locked. Use your test key (sk_test_…) or, once EscrowPay has approved your live account, set ALLOW_LIVE_PAYMENTS = true.'
        : null;
  const guard = () => { if (blocked) throw Object.assign(new Error(blocked), { definite: false, locked: true }); };

  // The order's EscrowPay transaction, created and activated once. Saved straight away, so a retry
  // never makes a second one (and the Idempotency-Key covers a timeout before it was saved).
  async function orderTransaction(order) {
    if (order.escrow_txn_id) return order.escrow_txn_id;
    if (!order.buyer_party_id) throw Object.assign(new Error('The buyer hasn’t been verified for this order.'), { definite: true });
    const seller = await first(env, 'SELECT * FROM sellers WHERE id = ?', order.seller_id);
    const payoutAccountId = await sellerPayoutAccount(ctx, client, seller);
    const deal = await first(env, 'SELECT item_title, inspection_hours FROM deals WHERE id = ?', order.deal_id);
    const bps = commissionBps(env, order);
    // Released money stays in TrustGap's wallet: TrustGap pays the seller itself (transfer below), so
    // EscrowPay must never pay out by itself as well.
    const payoutPreference = 'retain_in_wallet';
    const attempt = order.escrow_txn_attempt ? `-${order.escrow_txn_attempt}` : '';
    const create = (preference) => client.createTransaction({
      type: 'standard',
      amount_minor: order.amount,
      currency: 'NGN',
      funding_mode: 'exact',
      payer: { party_type: 'party', party_id: order.buyer_party_id },
      beneficiary: { party_type: 'party', party_id: seller.escrow_party_id },
      release_policy: 'manual_only',
      refund_policy: 'manual_only',
      payout_preference: preference,
      payout_account_id: payoutAccountId,
      ...(bps !== null ? { marketplace_commission_bps: bps } : {}),
      external_reference: order.ref,
      description: `${String(deal?.item_title || 'TrustGap order').slice(0, 120)}; released after delivery and inspection`,
      metadata: {
        trustgap_order: order.ref,
        seller_payout_kobo: order.seller_payout,
        inspection_window_hours: deal?.inspection_hours || config.inspectionHours,
      },
    }, `tg-order-${order.ref}-create-${preference}${attempt}`);
    const created = await create(payoutPreference);
    const txnId = String(pick(created, 'id', 'transaction_id', 'transaction.id') || '');
    if (!txnId) throw Object.assign(new Error('EscrowPay created the transaction but returned no id.'), { definite: true });
    await run(env, 'UPDATE orders SET escrow_txn_id = ? WHERE id = ? AND escrow_txn_id IS NULL', txnId, order.id);
    const status = lower(pick(created, 'status', 'state'));
    if (!status || status === 'draft') {
      try {
        await client.activate(txnId, Number(pick(created, 'version') ?? 1), `tg-order-${order.ref}-activate${attempt}`);
      } catch (err) {
        // Already active (an earlier try got through): carry on. Anything else stops here.
        const now = lower(pick(await client.getTransaction(txnId), 'status', 'state'));
        if (!now || now === 'draft') throw err;
      }
    }
    return txnId;
  }

  async function walletId() {
    const cached = env[WALLET_CACHE];
    if (cached && Date.now() - cached.at < 3600_000) return cached.id;
    const wallets = list(await client.wallets());
    const w = wallets.find((x) => lower(pick(x, 'currency')) === 'ngn' && pick(x, 'enabled') !== false) || wallets[0];
    const id = pick(w || {}, 'id', 'wallet_id');
    if (!id) throw Object.assign(new Error('EscrowPay returned no wallet for this account.'), { definite: false });
    env[WALLET_CACHE] = { at: Date.now(), id: String(id) };
    return String(id);
  }

  // Releases into TrustGap's wallet, once per ledger row: the release id is saved on the row, so a
  // retried payout never releases again. A seller payout releases everything still held (TrustGap's
  // share included), less what is set aside for the order's unfinished buyer refunds; a buyer refund
  // (when EscrowPay can't refund to the original transfer) releases exactly the refund.
  async function releaseOnce({ txnId, order, amount, refund, ledgerId, reference }) {
    const row = ledgerId ? await first(env, 'SELECT escrow_release_id FROM ledger WHERE id = ?', ledgerId) : null;
    if (row?.escrow_release_id) {
      const status = lower(pick(await client.getRelease(row.escrow_release_id), 'status', 'state'));
      if (DONE.has(status)) return row.escrow_release_id;
      if (NOT_PAID.has(status)) {
        await run(env, 'UPDATE ledger SET escrow_release_id = NULL WHERE id = ?', ledgerId);
        throw Object.assign(new Error(`EscrowPay's release for ${order.ref} ${status}; it will be tried again.`), { definite: false });
      }
      throw Object.assign(new Error(`Waiting for EscrowPay to complete the release for ${order.ref}.`), { definite: false });
    }
    const why = `TrustGap ${order.ref} (${reference}): ${refund ? 'refund to buyer' : 'buyer accepted the item'}`;
    // A release already made for this reference (a timeout after EscrowPay had made it).
    let data = list(await client.releases(txnId)).find((r) => String(pick(r, 'reason') || '').includes(`(${reference})`));
    if (!data) {
      const t = await client.getTransaction(txnId);
      const remaining = Math.max(0, (minor(pick(t, 'funded_minor')) || 0) - (minor(pick(t, 'released_minor')) || 0) - (minor(pick(t, 'refunded_minor')) || 0));
      let amountToRelease = Math.min(amount, remaining);
      if (!refund) {
        const reserved = await first(env, `SELECT COALESCE(SUM(amount), 0) n FROM ledger WHERE order_id = ? AND kind = 'buyer_refund'
          AND status NOT IN ('success', 'info') AND escrow_release_id IS NULL`, order.id);
        amountToRelease = Math.max(0, remaining - (reserved?.n || 0));
      }
      if (amountToRelease <= 0) throw Object.assign(new Error(`Nothing is held for order ${order.ref} at EscrowPay.`), { definite: true });
      data = await client.release(txnId, { amount_minor: amountToRelease, reason: why }, idemKey(reference, 'release'));
    }
    const id = String(pick(data, 'id', 'release_id', 'release.id') || '');
    if (!id) throw Object.assign(new Error('EscrowPay made the release but returned no id.'), { definite: false });
    if (ledgerId) await run(env, 'UPDATE ledger SET escrow_release_id = ? WHERE id = ?', id, ledgerId);
    const status = lower(pick(data, 'status', 'state', 'release.status'));
    if (!DONE.has(status)) throw Object.assign(new Error(`Waiting for EscrowPay to complete the release for ${order.ref}.`), { definite: false });
    return id;
  }

  // The buyer's refund account at EscrowPay (refunds paid from the wallet).
  async function buyerPayoutAccount(order, { bankCode, accountNumber }) {
    if (!order.buyer_party_id) throw Object.assign(new Error('The buyer has no EscrowPay party for this order.'), { definite: true });
    const code = escrowPayBankCode(bankCode, await ctx.payments.listBanks());
    if (!code) throw Object.assign(new Error(`EscrowPay doesn’t recognise the buyer’s refund bank (code ${bankCode}).`), { definite: true });
    const created = await client.createPayoutAccount({
      owner_type: 'party', owner_id: order.buyer_party_id, bank_code: code, account_number: accountNumber, is_default: true,
    }, idemKey('buyer', order.id, 'pac', code, accountNumber));
    const id = pick(created, 'id', 'payout_account_id', 'payout_account.id');
    if (!id) throw Object.assign(new Error('EscrowPay created the buyer’s payout account but returned no id.'), { definite: true });
    if (!['verified', 'active'].includes(lower(pick(created, 'status', 'verification_status')))) {
      try { await client.verifyPayoutAccount(id); } catch (err) { console.warn('EscrowPay payout account verify', err.message); }
    }
    return String(id);
  }

  // A payout from TrustGap's wallet. Final when EscrowPay says completed; failed ones are tried again
  // by TrustGap with a new reference (a new payout).
  async function payOut({ amount, payoutAccountId, txnId, reason, reference }) {
    const wallet = await walletId();
    let data;
    try {
      data = await client.payout(wallet, { amount_minor: amount, payout_account_id: payoutAccountId, ...(txnId ? { transaction_id: txnId } : {}), reason }, idemKey(reference, 'payout'));
    } catch (err) {
      // More than EscrowPay counts as the seller's share of this transaction (a dispute decision that
      // gives the seller more than the held money's split): paid from TrustGap's wallet balance instead.
      if (!txnId || !/destination_ineligible/.test(`${err.code} ${err.message}`)) throw err;
      data = await client.payout(wallet, { amount_minor: amount, payout_account_id: payoutAccountId, reason }, idemKey(reference, 'payout-wallet'));
    }
    const id = pick(data, 'id', 'payout_id', 'payout.id');
    const status = lower(pick(data, 'status', 'state', 'payout.status'));
    if (NOT_PAID.has(status)) {
      throw Object.assign(new Error(`EscrowPay payout ${status}${pick(data, 'failure_category') ? ` (${pick(data, 'failure_category')})` : ''}`), { definite: true });
    }
    return { status: DONE.has(status) ? 'success' : 'submitted', providerRef: id ? `payout:${id}` : null };
  }

  // Where to pay: an account number for an activated transaction, as the buyer's bank will show it.
  // With a test key, EscrowPay's hosted test checkout too (sandbox account numbers are pretend).
  async function paymentInstructions(txnId, amount, txRef) {
    const expires = new Date(ctx.now().getTime() + config.transferMinutes * 60_000);
    const data = await client.paymentAccount(txnId, {
      type: 'transaction_temporary',
      expected_amount_minor: amount,
      currency: 'NGN',
      expires_at: expires.toISOString(),
    }, `tg-pa-${txRef}`);
    const accountId = pick(data, 'id', 'payment_account_id', 'payment_account.id');
    let shown = {};
    let hosted = '';
    try {
      const session = await client.checkoutSession(txnId, `tg-cs-${txRef}`);
      shown = pick(session, 'payment_instructions') || {};
      if (isTest) hosted = String(pick(session, 'hosted_url') || '');
    } catch (err) {
      console.warn('EscrowPay checkout session', err.message);
    }
    // If EscrowPay would ask for more than TrustGap's total (its fee added on top because the fee payer
    // is set to "payer"), stop: TrustGap's total already includes it, so the buyer would pay twice.
    if (shown.amount_minor && Number(shown.amount_minor) !== amount) {
      throw Object.assign(new Error(`EscrowPay would ask the buyer for ${Number(shown.amount_minor) / 100} naira instead of ${amount / 100}. Set the fee payer to "business" in EscrowPay (Fees), so the buyer pays exactly TrustGap's total.`), { definite: true });
    }
    const bankCode = String(pick(data, 'bank_code') || shown.bank_code || '');
    const bank = (await ctx.payments.listBanks()).find((b) => b.code === bankCode);
    const exp = pick(data, 'expires_at', 'expiry', 'payment_account.expires_at');
    const expiresAt = exp ? new Date(exp) : null;
    const name = String(pick(data, 'account_name') || shown.account_name || '').trim();
    return {
      accountId: accountId ? String(accountId) : null,
      bankName: pick(data, 'bank_name', 'bank.name') || shown.bank_name || bank?.name
        || String(env.ESCROWPAY_BANK_NAME || (isTest ? 'EscrowPay test bank' : 'Rubies MFB')).trim(),
      accountNumber: String(pick(data, 'account_number', 'nuban') || shown.account_number || '') || null,
      // The name the buyer's bank shows on its name check, as EscrowPay's own checkout displays it
      // ("EscrowPay / Tubalcain Ads Enterprise"), so the payer sees the same name in both places.
      accountName: name ? (/escrowpay/i.test(name) ? name : `EscrowPay / ${name}`) : null,
      hosted: /^https:\/\/[^|\s]+$/.test(hosted) ? hosted : '',
      expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
    };
  }

  // The transaction and payment account behind one of TrustGap's payment references.
  async function accountFor(txRef) {
    const a = await first(env, 'SELECT provider_ref FROM transfer_accounts WHERE tx_ref = ?', txRef);
    const [txnId, accountId] = String(a?.provider_ref || '').split('|');
    return txnId ? { txnId, accountId: accountId || null } : null;
  }

  return {
    name: 'escrowpay',
    isTest,
    blocked,
    cards: false,
    client,
    async listBanks() {
      const cached = env[BANK_CACHE];
      if (cached && Date.now() - cached.at < 3600_000) return cached.banks;
      try {
        const banks = list(await client.banks())
          .map((b) => ({ code: String(pick(b, 'code', 'bank_code', 'nip_code') || ''), name: String(pick(b, 'name', 'bank_name') || '') }))
          .filter((b) => b.code && b.name)
          .sort((a, b) => a.name.localeCompare(b.name));
        if (!banks.length) return NIGERIAN_BANKS;
        env[BANK_CACHE] = { at: Date.now(), banks };
        return banks;
      } catch (err) {
        console.warn('EscrowPay banks', err.message);
        return NIGERIAN_BANKS;
      }
    },
    async resolveAccount({ bankCode, accountNumber }) {
      guard();
      try {
        const data = await client.resolveAccount(bankCode, accountNumber);
        const accountName = pick(data, 'account_name', 'accountName', 'name', 'account.account_name');
        if (!accountName) throw Object.assign(new Error('no name'), { definite: true });
        return { accountName: String(accountName) };
      } catch (err) {
        if (err.definite === false) throw new Error('We couldn’t reach the bank to check this account just now. Please try again in a minute.');
        throw new Error('We couldn’t find that account number at that bank. Check both and try again.');
      }
    },
    async createCheckout() {
      throw Object.assign(new Error('Card payments aren’t available. Please pay by bank transfer.'), { definite: true, locked: true });
    },
    async createTransferAccount({ order, txRef }) {
      guard();
      const txnId = await orderTransaction(order);
      const p = await paymentInstructions(txnId, order.amount, txRef);
      return {
        bankName: p.bankName,
        accountNumber: p.accountNumber,
        accountName: p.accountName,
        // With a test key, EscrowPay's hosted test checkout is kept after the ids (core/transfers.js).
        providerRef: `${txnId}|${p.accountId || ''}${p.hosted ? `|${p.hosted}` : ''}`,
        expiresAt: p.expiresAt,
      };
    },
    // An unpaid order that timed out: its EscrowPay transaction is cancelled (only possible before any
    // money is verified), and a new one is made if the buyer comes back to pay.
    async cancelUnpaid(order) {
      if (!order.escrow_txn_id || blocked) return false;
      try {
        const t = await client.getTransaction(order.escrow_txn_id);
        if (!['draft', 'pending_funding', 'active'].includes(lower(pick(t, 'status'))) || (minor(pick(t, 'funded_minor')) || 0) > 0) return false;
        await client.cancelTransaction(order.escrow_txn_id, { version: Number(pick(t, 'version') ?? 1), reason: `TrustGap ${order.ref}: not paid in time` },
          idemKey(order.ref, 'cancel', order.escrow_txn_attempt || 0));
      } catch (err) {
        console.warn('EscrowPay cancel', order.ref, err.message);
        return false;
      }
      await run(env, 'UPDATE orders SET escrow_txn_id = NULL, escrow_txn_attempt = escrow_txn_attempt + 1 WHERE id = ? AND escrow_txn_id = ?', order.id, order.escrow_txn_id);
      return true;
    },
    // A seller settling what they owe: a transaction of their own (they pay, and the whole amount goes
    // to TrustGap's wallet as commission), with an account number for this payment only. The charge
    // covers EscrowPay's fee on money in, so TrustGap receives exactly what is owed.
    async createDebtPayment({ seller, txRef, owed }) {
      guard();
      if (!seller.escrow_party_id) throw Object.assign(new Error('Verify your identity in Settings first.'), { definite: true, seller: true });
      const charge = debtCharge(owed);
      let payoutAccountId = null;
      try { payoutAccountId = await sellerPayoutAccount(ctx, client, seller); } catch { /* not needed to pay in */ }
      const created = await client.createTransaction({
        type: 'standard',
        amount_minor: charge,
        currency: 'NGN',
        funding_mode: 'exact',
        payer: { party_type: 'party', party_id: seller.escrow_party_id },
        beneficiary: { party_type: 'party', party_id: seller.escrow_party_id },
        release_policy: 'manual_only',
        refund_policy: 'manual_only',
        payout_preference: 'retain_in_wallet',
        ...(payoutAccountId ? { payout_account_id: payoutAccountId } : {}),
        marketplace_commission_bps: 10_000,
        external_reference: txRef,
        description: 'Seller settling their TrustGap balance',
        metadata: { trustgap_debt: txRef, owed_kobo: owed },
      }, idemKey(txRef, 'create'));
      const txnId = String(pick(created, 'id', 'transaction_id') || '');
      if (!txnId) throw Object.assign(new Error('EscrowPay created the transaction but returned no id.'), { definite: true });
      if (!lower(pick(created, 'status')) || lower(pick(created, 'status')) === 'draft') {
        await client.activate(txnId, Number(pick(created, 'version') ?? 1), idemKey(txRef, 'activate'));
      }
      const p = await paymentInstructions(txnId, charge, txRef);
      return { txnId, charge, ...p };
    },
    // Whether a seller's debt payment has arrived; once it has, it is released into TrustGap's wallet.
    async checkDebtPayment(row) {
      const t = await client.getTransaction(row.escrow_txn_id);
      const status = lower(pick(t, 'status'));
      const funded = minor(pick(t, 'funded_minor')) || 0;
      if (['cancelled', 'expired'].includes(status)) return { status: 'failed' };
      if (!['funded', 'active', 'released', 'partially_released'].includes(status) || funded <= 0) return { status: 'pending' };
      const left = funded - (minor(pick(t, 'released_minor')) || 0) - (minor(pick(t, 'refunded_minor')) || 0);
      if (left > 0) {
        const data = await client.release(row.escrow_txn_id, { amount_minor: left, reason: `TrustGap ${row.tx_ref}: seller balance settled` }, idemKey(row.tx_ref, 'release'));
        if (!DONE.has(lower(pick(data, 'status')))) return { status: 'pending' };
      }
      return { status: 'successful', amount: row.amount, currency: 'NGN', providerTxId: row.escrow_txn_id };
    },
    // What has arrived in this payment account, from EscrowPay's funding records. When the records
    // don't name their payment account, the transaction's own funded amount is used instead.
    async verify(txRef) {
      guard();
      const where = await accountFor(txRef);
      if (!where) return { status: 'not_found' };
      let data;
      try {
        data = await client.fundingRecords(where.txnId);
      } catch (err) {
        console.warn('EscrowPay funding records', err.message);
        return { status: 'pending' };
      }
      const records = list(data);
      const accountOf = (r) => pick(r, 'payment_account_id', 'payment_account.id', 'source.payment_account_id', 'payment_account');
      const named = records.some((r) => accountOf(r));
      const mine = named && where.accountId ? records.filter((r) => String(accountOf(r)) === where.accountId) : records;
      const received = mine.filter((r) => FUNDED.has(lower(pick(r, 'status', 'state'))));
      const amount = received.reduce((sum, r) => sum + (minor(pick(r, 'amount_minor', 'gross_amount_minor', 'received_amount_minor', 'amount_received_minor', 'credited_amount_minor')) || 0), 0);
      if (amount > 0) {
        return { status: 'successful', amount, currency: String(pick(received[0], 'currency') || 'NGN').toUpperCase(), providerTxId: where.txnId };
      }
      // Records that don't say which account they came in on: the transaction's verified total.
      const total = minor(pick(data, 'totals.verified_minor'));
      if (!named && total > 0) return { status: 'successful', amount: total, currency: String(pick(data, 'totals.currency') || 'NGN').toUpperCase(), providerTxId: where.txnId };
      if (!records.length) {
        try {
          const t = await client.getTransaction(where.txnId);
          const funded = minor(pick(t, 'funded_minor', 'funded_amount_minor', 'amount_funded_minor'));
          if (funded > 0) return { status: 'successful', amount: funded, currency: String(pick(t, 'currency') || 'NGN').toUpperCase(), providerTxId: where.txnId };
        } catch (err) {
          console.warn('EscrowPay transaction read', err.message);
        }
      }
      if (mine.length && mine.every((r) => FAILED.has(lower(pick(r, 'status', 'state'))))) return { status: 'failed' };
      return { status: 'pending' };
    },
    // EscrowPay's webhooks come to /webhooks/escrowpay (core/escrowpay.js), not the Flutterwave route.
    async parseWebhook() {
      return null;
    },
    // A seller payout: a release into TrustGap's wallet, then a payout to the seller's bank account.
    // A buyer refund: a refund from the held money to the buyer's transfer, or (where EscrowPay can't
    // do that yet) a release and a payout to the buyer's refund account.
    async transfer({ kind, order, amount, reference, ledgerId, bankCode, accountNumber }) {
      guard();
      const txnId = order?.escrow_txn_id;
      if (!txnId) throw Object.assign(new Error(`Order ${order?.ref} has no EscrowPay transaction.`), { definite: true });
      const refund = kind === 'buyer_refund';
      const row = ledgerId ? await first(env, 'SELECT escrow_release_id FROM ledger WHERE id = ?', ledgerId) : null;
      if (refund && !row?.escrow_release_id) {
        try {
          const data = await client.refund(txnId, { amount_minor: amount, source: 'escrow_held', reason: `TrustGap ${order.ref}: refund to buyer` }, reference.length >= 16 ? reference : idemKey(reference, 'refund'));
          const id = pick(data, 'id', 'refund_id', 'refund.id');
          const status = lower(pick(data, 'status', 'state', 'refund.status'));
          if (NOT_PAID.has(status)) throw Object.assign(new Error(`EscrowPay refund ${status}`), { definite: true });
          return { status: DONE.has(status) ? 'success' : 'submitted', providerRef: id ? `refund:${id}` : null };
        } catch (err) {
          if (!/provider_unavailable/.test(`${err.code} ${err.message}`)) throw err;
          console.warn('EscrowPay refunds to the original transfer are unavailable; refunding from the wallet', order.ref);
        }
      }
      await releaseOnce({ txnId, order, amount, refund, ledgerId, reference });
      const payoutAccountId = refund
        ? await buyerPayoutAccount(order, { bankCode, accountNumber })
        : await sellerPayoutAccount(ctx, client, await first(env, 'SELECT * FROM sellers WHERE id = ?', order.seller_id));
      return payOut({
        amount,
        payoutAccountId,
        txnId: refund ? null : txnId,
        reason: `TrustGap ${order.ref}: ${refund ? 'refund to buyer' : 'payment for the order'}`,
        reference,
      });
    },
    async verifyTransfer({ providerRef }) {
      const [type, id] = String(providerRef || '').split(':');
      if (!id || !['release', 'refund', 'payout'].includes(type)) return { status: 'pending' };
      try {
        const data = type === 'refund' ? await client.getRefund(id) : type === 'payout' ? await client.getPayout(id) : await client.getRelease(id);
        const status = lower(pick(data, 'status', 'state'));
        return {
          status: DONE.has(status) ? 'success' : NOT_PAID.has(status) ? 'failed' : 'pending',
          reason: pick(data, 'failure_reason', 'failure_category', 'reason', 'error.message') || undefined,
          providerRef,
        };
      } catch {
        return { status: 'pending' };
      }
    },
  };
}
