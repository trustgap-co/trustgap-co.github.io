import { sha256Hex } from './crypto.js';
import { formatNaira } from './money.js';

export const TERMS_VERSION = '2026-10-pilot-1';

// The version of the Terms of Service people tick to accept. Change it whenever the legal pages change,
// so every acceptance records which wording was agreed to.
export const TOS_VERSION = '2026-11-06'; // dispute fee: 4%, ₦1,000 to ₦15,000
export const TOS_DOCUMENTS = {
  seller: ['legal/terms.html', 'legal/seller-terms.html', 'legal/privacy.html'],
  buyer: ['legal/terms.html', 'legal/disputes.html', 'legal/privacy.html'],
};
const yes = (v) => v === true || v === 'yes';
export const acceptedTerms = (input) => yes(input?.terms_accepted);

export const RULES = (deal) => [
  'Your payment is held by TrustGap. The seller is not paid until the item is delivered and the inspection period ends.',
  'Check the item at the door. Only give the rider your 4-digit delivery PIN if it matches this description.',
  `After delivery you have ${deal.inspection_hours % 24 === 0 && deal.inspection_hours > 24 ? `${deal.inspection_hours / 24} days` : `${deal.inspection_hours} hours`} (set by the seller for this deal) to report a hidden problem. If you report nothing, the payment is expected to be released to the seller when that time ends. A report holds it for review.`,
  `If the seller does not hand the item to the courier within ${deal.delivery_days} day(s), you get a full refund.`,
  'Every refund is sent minus the bank transfer fee: ₦40, or ₦70 for a refund above ₦50,000.',
  'Wrong, fake, damaged or not-as-described item: the item goes back to the seller and you get a full refund.',
  'If you refuse a correct item, the cost of delivery and return may be deducted from your refund. Every deduction is shown to you in writing.',
  'Disputes are decided by TrustGap staff using evidence from both sides and the courier. You can appeal once by replying to the decision.',
  ...(deal.dispute_fee ? [`If TrustGap decides a dispute, whoever is found at fault (buyer or seller) pays a dispute fee of ${formatNaira(deal.dispute_fee)}. No fee is charged when the courier is at fault or no one is.`] : []),
];

// The exact deal and rules the buyer sees and accepts. Stored with the order, hashed, never changed.
export async function snapshotTerms(deal, seller, photoHashes = [], promo = null, acknowledgedAt = null, tosAcceptedAt = null) {
  const terms = {
    version: TERMS_VERSION,
    deal_token: deal.token,
    seller: { business_name: seller.business_name, identity_verified: Boolean(seller.identity_verified_at) },
    item: {
      title: deal.item_title,
      description: deal.item_description,
      condition: deal.item_condition,
      quantity: deal.quantity,
      photos_sha256: photoHashes,
    },
    money: {
      item_price: deal.item_price,
      delivery_fee: deal.delivery_fee,
      delivery_payer: deal.delivery_payer,
      dispute_fee: deal.dispute_fee || 0,
      platform_fee: deal.platform_fee,
      processing_fee: deal.processing_fee,
      fee_payer: deal.fee_payer,
      promo_code: promo?.code || deal.promo_code || null,
      promo_discount: promo?.discount || 0,
      buyer_total: deal.buyer_total - (promo?.discount || 0),
    },
    delivery: {
      address: deal.delivery_address,
      landmark: deal.delivery_landmark,
      state: deal.delivery_state,
      ships_from: deal.pickup_state,
      ship_within_days: deal.delivery_days,
      weight_kg: deal.weight_kg,
    },
    inspection_hours: deal.inspection_hours,
    rules: RULES(deal),
    // The change-of-mind notice the buyer accepted in a pop-up before continuing (exact wording).
    buyer_acknowledgement: acknowledgedAt && { text: fillConsent('buyer', deal.delivery_fee, deal.dispute_fee), at: acknowledgedAt },
    // The buyer ticked "I agree to the TrustGap Terms of Service" in step 1.
    terms_of_service: tosAcceptedAt && { version: TOS_VERSION, documents: TOS_DOCUMENTS.buyer, at: tosAcceptedAt },
  };
  const json = JSON.stringify(terms);
  return { json, hash: await sha256Hex(json) };
}

// The two confirmations shown as pop-ups before a deal goes ahead. The website shows exactly this
// wording (from /api/config, with {fee} filled in), and the filled-in wording is what gets recorded.
export const CONSENTS = {
  seller: {
    title: 'One last check before you send the link',
    body: 'Thank you for selling safely. Please make sure the item is in good condition, exactly as you agreed with the buyer. If the buyer reports a problem and TrustGap finds the item wasn’t as described, the buyer is refunded and you pay for the delivery there and back: twice the delivery fee ({fee}), plus the dispute fee ({dispute}). An honest, careful description protects you too.',
    confirm: 'Yes, the item is as agreed',
  },
  buyer: {
    title: 'Before you pay: one important thing',
    body: 'We want this deal to go well for you. If the item arrives wrong, damaged, fake or not as described, you get a full refund and we’ll help you through it. But once you pay, the seller sends the item, so if you change your mind, or refuse an item that matches this description, the delivery there and back is paid from your refund: twice the delivery fee ({fee}), plus the dispute fee ({dispute}) if TrustGap has to decide it. If you’re unsure about anything, ask the seller first. It’s completely fine to wait.',
    confirm: 'I understand. Continue',
  },
};

// {fee} is twice the delivery fee; {dispute} the deal's dispute fee (the clause is dropped when there is none).
export const fillConsentBody = (body, deliveryFeeKobo, disputeFeeKobo = 0) =>
  (disputeFeeKobo ? body.replace('{dispute}', formatNaira(disputeFeeKobo)) : body.replace(/, plus the dispute fee \(\{dispute\}\)( if TrustGap has to decide it)?/, ''))
    .replace('{fee}', formatNaira(2 * deliveryFeeKobo));
export const fillConsent = (who, deliveryFeeKobo, disputeFeeKobo = 0) =>
  `${CONSENTS[who].title} ${fillConsentBody(CONSENTS[who].body, deliveryFeeKobo, disputeFeeKobo)}`;
