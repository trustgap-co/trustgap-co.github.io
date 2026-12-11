// All amounts are integer kobo (₦1 = 100 kobo) to avoid floating-point errors.

export function nairaToKobo(input) {
  const s = String(input ?? '').replace(/[,\s₦]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function formatNaira(kobo) {
  const naira = kobo / 100;
  return '₦' + naira.toLocaleString('en-NG', {
    minimumFractionDigits: kobo % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

// The TrustGap fee: one percentage of the item price, with a minimum and a maximum (maxKobo 0 = no cap),
// in whole naira. TrustGap pays its payment partner's charges out of it. (`tierKobo` and `percentAbove`
// allow a lower rate above a price; unset, one rate applies to the whole price.)
export function platformFee(itemPriceKobo, fee) {
  const tier = fee.tierKobo || Infinity;
  const above = Math.max(0, itemPriceKobo - tier);
  const raw = ((itemPriceKobo - above) * fee.percent + above * (fee.percentAbove ?? fee.percent)) / 100;
  const pf = Math.max(fee.minKobo, Math.round(raw / 100) * 100);
  return fee.maxKobo ? Math.min(fee.maxKobo, pf) : pf;
}

// The early-access code: half the TrustGap fee, in whole naira.
export const halfFee = (feeKobo) => Math.round(feeKobo / 200) * 100;

// What the payment partner keeps from a payment (an estimate for the ledger; customers never see it):
// a percentage of the payment (a lower one above tierKobo, at most capKobo), a fixed charge per
// payment, and the payout fee for sending the seller's money (smaller up to payoutTierKobo).
export function processingCost(paymentKobo, payoutKobo, pc) {
  const tier = pc.tierKobo || Infinity;
  let pct = (Math.min(paymentKobo, tier) * pc.percent + Math.max(0, paymentKobo - tier) * (pc.percentAbove ?? pc.percent)) / 100;
  if (pc.capKobo) pct = Math.min(pct, pc.capKobo);
  const payout = payoutKobo > 0 ? (pc.payoutTierKobo && payoutKobo > pc.payoutTierKobo ? pc.payoutLargeKobo : pc.payoutSmallKobo) : 0;
  return Math.round(pct) + (pc.fixedKobo || 0) + (payout || 0);
}

// What comes off every refund: the payment partner's fee for sending it (₦40 up to ₦50,000, ₦70 above).
export function refundFee(amountKobo, rf) {
  if (!(amountKobo > 0) || !rf) return 0;
  const fee = rf.tierKobo && amountKobo > rf.tierKobo ? rf.largeKobo : rf.smallKobo;
  return Math.min(fee || 0, amountKobo);
}

// What TrustGap charges for delivery: the courier's price plus the handling margin, in whole naira.
// The courier's cost plus TrustGap's handling margin: a percentage, at least minKobo, at most capKobo.
export function deliveryPrice(courierKobo, margin) {
  if (!margin?.percent && !margin?.minKobo) return courierKobo;
  let m = Math.round((courierKobo * (margin.percent || 0)) / 100);
  if (margin.capKobo) m = Math.min(m, margin.capKobo);
  if (margin.minKobo) m = Math.max(m, margin.minKobo);
  return Math.ceil((courierKobo + m) / 100) * 100;
}

// The dispute fee for an item: a percentage of its price, between a minimum and a maximum.
export function disputeFee(itemPriceKobo, d) {
  if (!d?.maxKobo) return 0;
  return Math.min(d.maxKobo, Math.max(d.minKobo, Math.round((itemPriceKobo * d.percent) / 100 / 100) * 100));
}

// Who pays what, from fixed amounts. Invariant: buyerTotal - sellerPayout = delivery + platform + processing
// (processing is 0 on deals made since the one-fee change).
// deliveryPayer and feePayer are each 'buyer', 'seller' or 'split'. A split gives the buyer half,
// rounded up to whole naira (no kobo on screen); the seller's half is the rest.
export const buyerPart = (payer, amount) => (payer === 'buyer' ? amount : payer === 'split' ? Math.ceil(amount / 200) * 100 : 0);

export function splitCharges({ itemPrice, deliveryFee, deliveryPayer, feePayer, platformFee: pf, processingFee: pr }) {
  const buyerDelivery = buyerPart(deliveryPayer, deliveryFee);
  const buyerPlatformShare = buyerPart(feePayer, pf);
  const buyerProcessingShare = buyerPart(feePayer, pr);
  const buyerFeeShare = buyerPlatformShare + buyerProcessingShare;
  return {
    itemPrice,
    deliveryFee,
    platformFee: pf,
    processingFee: pr,
    buyerPlatformShare,
    buyerProcessingShare,
    buyerFeeShare,
    sellerFeeShare: pf + pr - buyerFeeShare,
    buyerDelivery,
    sellerDelivery: deliveryFee - buyerDelivery,
    buyerTotal: itemPrice + buyerDelivery + buyerFeeShare,
    sellerPayout: itemPrice - (deliveryFee - buyerDelivery) - (pf + pr - buyerFeeShare),
  };
}

// Prices a new deal with the current fee settings. Deals made before the one-fee change also carry a
// separate processing amount; new ones have processingFee 0.
export function quote({ itemPrice, deliveryFee, deliveryPayer, feePayer }, fee) {
  return splitCharges({ itemPrice, deliveryFee, deliveryPayer, feePayer, platformFee: platformFee(itemPrice, fee), processingFee: 0 });
}
