import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nairaToKobo, quote, platformFee, halfFee, processingCost, refundFee, splitCharges, formatNaira } from '../src/lib/money.js';
import { loadConfig } from '../src/config.js';
import { namesMatch } from '../src/lib/names.js';
import { encrypt, decrypt, signLink, verifyLink, safeEqual } from '../src/lib/crypto.js';
import { parseMonnifyDate } from '../src/providers/identity/monnify.js';

const fee = { percent: 4, minKobo: 100_000, maxKobo: 3_000_000 };

test('nairaToKobo parses amounts people type', () => {
  assert.equal(nairaToKobo('45,000'), 4_500_000);
  assert.equal(nairaToKobo('₦1,250.5'), 125_050);
  assert.equal(nairaToKobo('12.345'), null);
  assert.equal(nairaToKobo('abc'), null);
  assert.equal(formatNaira(5_023_800), '₦50,238');
});

test('TrustGap fee: 4% of the item, at least ₦1,000, at most ₦30,000', () => {
  assert.equal(platformFee(500_000, fee), 100_000); // 4% of ₦5,000 = ₦200 -> minimum ₦1,000
  assert.equal(platformFee(2_500_000, fee), 100_000); // ₦25,000 -> exactly ₦1,000
  assert.equal(platformFee(4_500_000, fee), 180_000);
  assert.equal(platformFee(75_000_000, fee), 3_000_000); // ₦750,000 -> exactly ₦30,000
  assert.equal(platformFee(100_000_000, fee), 3_000_000); // ₦1,000,000 -> ₦40,000, capped
  assert.equal(platformFee(4_512_300, fee), 180_500); // whole naira
  assert.equal(platformFee(50_000_000, { ...fee, maxKobo: 0 }), 2_000_000); // cap 0 = no cap
});

test('EARLYGAP halves the fee, in whole naira', () => {
  assert.equal(halfFee(180_000), 90_000);
  assert.equal(halfFee(100_000), 50_000);
  assert.equal(halfFee(180_100), 90_100); // ₦900.50 rounds to ₦901
  assert.equal(halfFee(0), 0);
});

test('quote: one TrustGap fee, nothing else added, and the totals balance', () => {
  for (const itemPrice of [50_000, 4_500_001, 9_500_000, 30_000_000]) {
    for (const deliveryPayer of ['buyer', 'seller']) {
      for (const feePayer of ['buyer', 'seller', 'split']) {
        const q = quote({ itemPrice, deliveryFee: 350_000, deliveryPayer, feePayer }, fee);
        const label = `${itemPrice}/${deliveryPayer}/${feePayer}`;
        assert.equal(q.processingFee, 0, label);
        assert.equal(q.buyerTotal - q.sellerPayout, q.deliveryFee + q.platformFee, label);
      }
    }
  }
  const q = quote({ itemPrice: 4_500_000, deliveryFee: 322_500, deliveryPayer: 'buyer', feePayer: 'buyer' }, fee);
  assert.equal(q.platformFee, 180_000);
  assert.equal(q.buyerTotal, 5_002_500, 'the home page example: ₦45,000 + ₦3,225 + ₦1,800');
  assert.equal(q.sellerPayout, 4_500_000);
});

test('EscrowPay’s costs come out of the TrustGap fee', () => {
  const pc = loadConfig({ PAYMENT_PROVIDER: 'escrowpay' }).processing;
  // ₦50,025 paid in, ₦45,000 paid out: 1.5% (₦750.38) + ₦150 + ₦40 payout.
  assert.equal(processingCost(5_002_500, 4_500_000, pc), 75_038 + 15_000 + 4_000);
  assert.ok(processingCost(5_002_500, 4_500_000, pc) < 180_000, 'TrustGap keeps the rest of its ₦1,800');
  // ₦1,000,000: 1.5% to ₦250k then 1.25%, + ₦150 + ₦70 payout; still inside the ₦30,000 cap.
  const big = processingCost(100_000_000, 97_000_000, pc);
  assert.equal(big, 375_000 + 937_500 + 15_000 + 7_000);
  assert.ok(big < 3_000_000);
});

test('refunds: everything back minus the ₦40/₦70 transfer fee', () => {
  const rf = { smallKobo: 4_000, largeKobo: 7_000, tierKobo: 5_000_000 };
  assert.equal(refundFee(5_000_000, rf), 4_000); // ₦50,000 exactly
  assert.equal(refundFee(5_002_500, rf), 7_000);
  assert.equal(refundFee(2_000, rf), 2_000, 'never more than the refund');
  assert.equal(refundFee(0, rf), 0);
  assert.equal(refundFee(5_002_500, null), 0);
});

test('Monnify dates are read correctly', () => {
  assert.equal(parseMonnifyDate('01-Jan-1990'), '1990-01-01');
  assert.equal(parseMonnifyDate('5-Nov-1988'), '1988-11-05');
  assert.equal(parseMonnifyDate('1994-06-02T00:00:00'), '1994-06-02');
  assert.equal(parseMonnifyDate(''), '');
});

test('names match despite order, middle names and case', () => {
  assert.ok(namesMatch('Chioma Okafor', 'CHIOMA NGOZI OKAFOR'));
  assert.ok(namesMatch('okafor chioma', 'CHIOMA NGOZI OKAFOR'));
  assert.ok(!namesMatch('Chioma Adeyemi', 'CHIOMA NGOZI OKAFOR'));
  assert.ok(!namesMatch('Chioma', 'CHIOMA NGOZI OKAFOR'));
});

test('encryption round-trips and fails with the wrong key', async () => {
  const enc = await encrypt('0123456789', 's3cret');
  assert.notEqual(enc, '0123456789');
  assert.equal(await decrypt(enc, 's3cret'), '0123456789');
  await assert.rejects(() => decrypt(enc, 'wrong'));
});

test('signed links verify, expire and resist tampering', async () => {
  const now = new Date('2026-10-22T10:00:00Z');
  const token = await signLink('k', 'rider-7', new Date(now.getTime() + 3_600_000));
  assert.equal(await verifyLink('k', token, now), 'rider-7');
  assert.equal(await verifyLink('k', token.replace('rider-7', 'rider-8'), now), null);
  assert.equal(await verifyLink('other', token, now), null);
  assert.equal(await verifyLink('k', token, new Date(now.getTime() + 7_200_000)), null);
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abd'));
});

test('a 50/50 split never shows kobo and the halves add up', () => {
  for (const amount of [322_500, 322_550, 105_700, 99]) {
    const q = splitCharges({ itemPrice: 4_500_000, deliveryFee: amount, deliveryPayer: 'split', feePayer: 'split', platformFee: 180_000, processingFee: amount });
    assert.equal(q.buyerDelivery % 100, 0);
    assert.equal(q.buyerProcessingShare % 100, 0);
    assert.equal(q.buyerDelivery + q.sellerDelivery, amount);
  }
});
