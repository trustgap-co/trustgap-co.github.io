// Buyer verification (BUYER_VERIFICATION, always on with EscrowPay). EscrowPay holds money only for
// people it has verified, so before a buyer's first payment they give their NIN or BVN and date of
// birth once, at checkout step 2. No account and no password: the check is remembered by phone number,
// so next time the buyer leaves the fields empty.
//
// TrustGap never stores the NIN or BVN: only EscrowPay's party id, the name on the record and which
// kind of number it was. Each check costs a fee, so a phone number gets 3 tries a day.
import { first, run, all } from '../lib/db.js';
import { namesMatch } from '../lib/names.js';
import { hit } from '../lib/limits.js';
import { UserError, iso, str, sandboxName, normalisePhone } from './common.js';

export const BUYER_ID_TYPES = { nin: 'NIN', bvn: 'BVN' };

// The buyer's refund account: a real account, in their own name. Used at checkout and when a buyer
// starts a request.
export async function checkRefundAccount(ctx, { buyerName, bankCode, accountNumber }) {
  bankCode = str(bankCode);
  accountNumber = str(accountNumber);
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError('Refund account number must be 10 digits.');
  const bank = (await ctx.payments.listBanks()).find((b) => b.code === bankCode);
  if (!bank) throw new UserError('Choose the bank for refunds.');
  let accountName;
  try {
    ({ accountName } = await ctx.payments.resolveAccount({ bankCode, accountNumber }));
  } catch (err) {
    throw new UserError(err.locked ? err.message : `Refund account: ${err.message}`, err.locked ? 503 : 400);
  }
  if (!sandboxName(ctx, accountName) && !namesMatch(buyerName, accountName)) {
    throw new UserError(
      `The refund account belongs to "${accountName}". Refunds can only go to an account in your own name. Use your own account, or enter your name exactly as your bank has it.`,
    );
  }
  return { bankCode, accountNumber, bank, accountName };
}
const TRIES_PER_DAY = 3;

// The buyer's EscrowPay party id for this order, verifying them first if this phone number is new.
// Returns null when buyer verification is off.
export async function verifiedBuyer(ctx, { name, phone, email, input }) {
  if (!ctx.config.buyerVerification) return null;
  const known = await first(ctx.env, 'SELECT * FROM escrow_buyers WHERE phone = ?', phone);
  const idNumber = str(input.buyer_id_number).replace(/\s/g, '');
  if (known && !idNumber) {
    if (!sandboxName(ctx, known.verified_name) && !namesMatch(name, known.verified_name)) {
      throw new UserError(`This phone number was verified under a different name. Enter your name as on your ${BUYER_ID_TYPES[known.id_type] || 'NIN or BVN'}, or use your own phone number.`);
    }
    return known.party_id;
  }

  const idType = str(input.buyer_id_type).toLowerCase();
  if (!BUYER_ID_TYPES[idType]) throw new UserError('Choose NIN or BVN to verify your identity. This is needed once, before your first payment.');
  if (!/^\d{11}$/.test(idNumber)) throw new UserError(`Your ${BUYER_ID_TYPES[idType]} is 11 digits.`);
  const dob = str(input.buyer_dob);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new UserError('Enter your date of birth, as on your ' + BUYER_ID_TYPES[idType] + '.');
  if (!(input.buyer_id_consent === true || input.buyer_id_consent === 'yes')) {
    throw new UserError(`Tick the box to agree to TrustGap’s payment partner checking your ${BUYER_ID_TYPES[idType]}.`);
  }
  if (!(await hit(ctx, `buyer-id:${phone}:${iso(ctx.now()).slice(0, 10)}`, TRIES_PER_DAY, 86_400))) {
    throw new UserError('Too many identity checks for this phone number today. Please try again tomorrow, or contact TrustGap support.', 429);
  }

  let person;
  await recordIdCheck(ctx);
  try {
    person = await ctx.identity.verify({ idType, idNumber, dob, email, phone, name });
  } catch (err) {
    if (err.retryable) throw new UserError(`Identity check unavailable: ${err.message}`, 503);
    throw new UserError(`We couldn’t verify that ${BUYER_ID_TYPES[idType]}: ${String(err.message).replace(/\.$/, '')}. Check the number and your date of birth.`);
  }
  const officialName = person.fullName || [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ');
  if (!sandboxName(ctx, officialName) && !namesMatch(name, officialName)) {
    throw new UserError(`This ${BUYER_ID_TYPES[idType]} is registered to a different name. Enter your full name as it is on your ${BUYER_ID_TYPES[idType]}.`);
  }
  if (person.dob && person.dob !== dob) throw new UserError(`The date of birth doesn’t match the ${BUYER_ID_TYPES[idType]} record.`);
  if (!person.partyId) throw new UserError('Identity check unavailable: please try again in a few minutes.', 503);

  await run(ctx.env, `INSERT INTO escrow_buyers (phone, party_id, verified_name, id_type, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(phone) DO UPDATE SET party_id = excluded.party_id, verified_name = excluded.verified_name, id_type = excluded.id_type`,
  phone, person.partyId, officialName.toUpperCase(), idType, iso(ctx.now()));
  return person.partyId;
}

// Each NIN or BVN check EscrowPay makes with a live key is billed to TrustGap's wallet (₦80 by
// default, ID_CHECK_FEE_NAIRA): a cost in the ledger. Free in the sandbox, so nothing is recorded then.
export async function recordIdCheck(ctx) {
  if (ctx.identity?.name !== 'escrowpay' || ctx.payments?.isTest || !(ctx.config.idCheckFeeKobo > 0)) return;
  try {
    await run(ctx.env, 'INSERT INTO ledger (order_id, kind, amount, counterparty, status, created_at) VALUES (NULL, ?, ?, ?, ?, ?)',
      'id_check', ctx.config.idCheckFeeKobo, 'escrowpay', 'success', iso(ctx.now()));
  } catch (err) {
    console.error('id check cost not recorded', err.message);
  }
}

// Admin: phone numbers that have used today's identity checks, and resetting them (each check costs a
// fee, so this is a person's decision, e.g. after the buyer confirms they mistyped their date of birth).
export async function lockedBuyers(ctx) {
  const rows = await all(ctx.env, "SELECT key, count, reset_at FROM rate_limits WHERE key LIKE 'buyer-id:%' AND reset_at > ? ORDER BY reset_at DESC LIMIT 100", iso(ctx.now()));
  return rows.map((r) => ({ phone: r.key.split(':')[1], tries: r.count, locked: r.count >= TRIES_PER_DAY, until: r.reset_at }));
}
export async function resetBuyerChecks(ctx, phoneInput) {
  let phone;
  try { phone = normalisePhone(phoneInput); } catch { throw new UserError('Enter the buyer’s phone number.'); }
  const res = await run(ctx.env, 'UPDATE rate_limits SET count = 0 WHERE key LIKE ?', `buyer-id:${phone}:%`);
  return { phone, reset: res.meta.changes > 0 };
}
