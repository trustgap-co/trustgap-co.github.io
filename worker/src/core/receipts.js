// Status receipts (STATUS_RECEIPTS = on; buyer receipts: BUYER_RECEIPTS = on). After an order is completed and the seller has been paid,
// the seller can make a picture for WhatsApp Status or Instagram Stories. The picture carries a code
// and a QR code that open trustgap.co/receipt.html?c=<code>: that page shows what really happened, so
// an edited or made-up receipt is easy to catch. The buyer's name, phone and address never appear.
import { first, run } from '../lib/db.js';
import { UserError, iso, str, getSeller, normalisePhone } from './common.js';
import { sellerHistoryFor, dealPhotos } from './deals.js';
import { badgeFor } from './badge.js';
import { publicSellerPhoto } from './seller-photos.js';
import { namesMatch } from '../lib/names.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L: easy to read out and type
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => ALPHABET[b % ALPHABET.length]).join('');
// "TG-ABCDE-FGHJK" for people; the plain code in addresses. Anything typed is tidied up first.
export const prettyCode = (c) => `TG-${c.slice(0, 5)}-${c.slice(5)}`;
export const cleanCode = (c) => str(c).toUpperCase().replace(/^TG-?/, '').replace(/[^A-Z0-9]/g, '');
export const receiptUrl = (ctx, code) => `${ctx.config.siteUrl}/receipt.html?c=${code}`;

// What the item is called on a receipt: short, and no way to reach anyone.
function itemLine(raw) {
  const item = str(raw).replace(/\s+/g, ' ');
  if (item.length < 2 || item.length > 40) throw new UserError('Describe the item in 2 to 40 characters.');
  if (/\d{7,}|@|https?:|www\./i.test(item.replace(/\s/g, ''))) throw new UserError('Leave out phone numbers, handles and links.');
  return item;
}

// Whether this order can have a receipt yet: completed, no dispute, and the seller's money sent.
async function eligibility(ctx, order) {
  if (order.status !== 'completed') return 'after the order is completed';
  if (await first(ctx.env, 'SELECT id FROM disputes WHERE order_id = ?', order.id)) return null; // never for disputed orders
  const payout = await first(ctx.env, "SELECT status FROM ledger WHERE order_id = ? AND kind = 'seller_payout' ORDER BY id DESC LIMIT 1", order.id);
  if (payout?.status !== 'success') return 'once your payout has been sent';
  return 'ok';
}

// What the seller's order page needs: can they make one, and the one they made.
export async function receiptForSeller(ctx, order, deal) {
  if (!ctx.config.statusReceipts) return null;
  const when = await eligibility(ctx, order);
  if (!when) return null;
  // The seller's name, badge and photo, for drawing the picture. Same as the check page shows.
  const seller = await getSeller(ctx, order.seller_id);
  const history = await sellerHistoryFor(ctx, seller);
  return {
    ready: when === 'ok',
    available: when === 'ok' ? null : when,
    code: order.receipt_code ? prettyCode(order.receipt_code) : null,
    url: order.receipt_code ? receiptUrl(ctx, order.receipt_code) : null,
    item_line: order.receipt_item || deal.item_title.slice(0, 40),
    show_amount: Boolean(order.receipt_show_amount),
    amount: deal.item_price,
    state: order.delivery_state,
    completed_at: order.closed_at,
    seller: { business_name: seller.business_name, badge: badgeFor(ctx.config, seller, history), photo_url: await publicSellerPhoto(ctx, seller) },
  };
}

export async function saveReceipt(ctx, seller, orderId, input) {
  if (!ctx.config.statusReceipts) throw new UserError('Status receipts aren’t available yet.', 403);
  const order = await first(ctx.env, 'SELECT * FROM orders WHERE id = ? AND seller_id = ?', Number(orderId), seller.id);
  if (!order) throw new UserError('Order not found.', 404);
  const when = await eligibility(ctx, order);
  if (when !== 'ok') throw new UserError(when ? `You can make a receipt ${when}.` : 'Receipts aren’t available for orders that had a dispute.');
  const item = itemLine(input.item_line);
  const code = order.receipt_code || newCode();
  await run(ctx.env, 'UPDATE orders SET receipt_code = ?, receipt_item = ?, receipt_show_amount = ?, receipt_created_at = COALESCE(receipt_created_at, ?) WHERE id = ?',
    code, item, input.show_amount === true ? 1 : 0, iso(ctx.now()), order.id);
  const deal = await first(ctx.env, 'SELECT * FROM deals WHERE id = ?', order.deal_id);
  return { receipt: await receiptForSeller(ctx, { ...order, receipt_code: code, receipt_item: item, receipt_show_amount: input.show_amount === true ? 1 : 0 }, deal) };
}

// The public check page. Shows only what the seller chose to share, and the seller's live record.
export async function publicReceipt(ctx, rawCode) {
  const code = cleanCode(rawCode);
  const order = code.length === 10 && ctx.config.statusReceipts ? await first(ctx.env, 'SELECT * FROM orders WHERE receipt_code = ?', code) : null;
  if (!order) return code.length === 10 ? publicBuyerReceipt(ctx, code) : { found: false };
  const seller = await getSeller(ctx, order.seller_id);
  const deal = await first(ctx.env, 'SELECT item_price FROM deals WHERE id = ?', order.deal_id);
  const history = await sellerHistoryFor(ctx, seller);
  return {
    found: true,
    kind: 'seller',
    // Still true unless the order was later refunded.
    valid: order.status === 'completed',
    code: prettyCode(code),
    item: order.receipt_item,
    amount: order.receipt_show_amount ? deal.item_price : null,
    state: order.delivery_state,
    paid_at: order.paid_at,
    completed_at: order.closed_at,
    seller: {
      business_name: seller.business_name,
      badge: badgeFor(ctx.config, seller, history),
      photo_url: await publicSellerPhoto(ctx, seller),
      completed: history.completed,
      since: seller.created_at,
    },
  };
}

// ---------------------------------------------------------------- buyer receipts (BUYER_RECEIPTS)
// "I bought this safely with TrustGap": a picture the buyer can post. Safer defaults than the
// seller's: no price and no state unless the buyer shows them, and only the month. The item photo is
// drawn on the buyer's phone (the seller's listing photo, if the seller allows it, or the buyer's own
// photo, which is never uploaded); the check page shows no photo and nothing about the buyer.

// Whether the buyer can make one: a completed order with no dispute, by a buyer who isn't the seller
// (a seller can't make their own buyer receipts by buying from themselves).
async function buyerCanShare(ctx, order, seller) {
  if (!ctx.config.buyerReceipts || order.status !== 'completed') return false;
  if (await first(ctx.env, 'SELECT id FROM disputes WHERE order_id = ?', order.id)) return false;
  const phone = (p) => { try { return normalisePhone(p); } catch { return p; } };
  if (phone(order.buyer_phone) === phone(seller.phone) || namesMatch(order.buyer_name, seller.full_name)) return false;
  return true;
}

const monthOf = (d) => (d ? String(d).slice(0, 7) : null);

export async function receiptForBuyer(ctx, order, deal) {
  const seller = await getSeller(ctx, order.seller_id);
  if (!(await buyerCanShare(ctx, order, seller))) return null;
  const history = await sellerHistoryFor(ctx, seller);
  const photos = seller.buyer_photo_ok ? await dealPhotos(ctx, deal) : [];
  return {
    code: order.buyer_receipt_code ? prettyCode(order.buyer_receipt_code) : null,
    url: order.buyer_receipt_code ? receiptUrl(ctx, order.buyer_receipt_code) : null,
    item_line: order.buyer_receipt_item || deal.item_title.slice(0, 40),
    show_amount: Boolean(order.buyer_receipt_show_amount),
    show_state: Boolean(order.buyer_receipt_show_state),
    amount: deal.item_price,
    state: order.delivery_state,
    month: monthOf(order.closed_at),
    listing_photo: photos[0] || null,
    seller: { business_name: seller.business_name, badge: badgeFor(ctx.config, seller, history) },
  };
}

export async function saveBuyerReceipt(ctx, order, input) {
  if (!ctx.config.buyerReceipts) throw new UserError('Buyer receipts aren’t available yet.', 403);
  const seller = await getSeller(ctx, order.seller_id);
  if (!(await buyerCanShare(ctx, order, seller))) {
    throw new UserError(order.status !== 'completed' ? 'You can share a receipt once the order is completed.' : 'A receipt isn’t available for this order.');
  }
  const item = itemLine(input.item_line);
  const code = order.buyer_receipt_code || newCode();
  const showAmount = input.show_amount === true ? 1 : 0;
  const showState = input.show_state === true ? 1 : 0;
  await run(ctx.env, 'UPDATE orders SET buyer_receipt_code = ?, buyer_receipt_item = ?, buyer_receipt_show_amount = ?, buyer_receipt_show_state = ?, buyer_receipt_created_at = COALESCE(buyer_receipt_created_at, ?) WHERE id = ?',
    code, item, showAmount, showState, iso(ctx.now()), order.id);
  const deal = await first(ctx.env, 'SELECT * FROM deals WHERE id = ?', order.deal_id);
  return { receipt: await receiptForBuyer(ctx, { ...order, buyer_receipt_code: code, buyer_receipt_item: item, buyer_receipt_show_amount: showAmount, buyer_receipt_show_state: showState }, deal) };
}

async function publicBuyerReceipt(ctx, code) {
  const order = ctx.config.buyerReceipts ? await first(ctx.env, 'SELECT * FROM orders WHERE buyer_receipt_code = ?', code) : null;
  if (!order) return { found: false };
  const seller = await getSeller(ctx, order.seller_id);
  const deal = await first(ctx.env, 'SELECT item_price FROM deals WHERE id = ?', order.deal_id);
  const history = await sellerHistoryFor(ctx, seller);
  return {
    found: true,
    kind: 'buyer',
    valid: order.status === 'completed',
    code: prettyCode(code),
    item: order.buyer_receipt_item,
    amount: order.buyer_receipt_show_amount ? deal.item_price : null,
    state: order.buyer_receipt_show_state ? order.delivery_state : null,
    month: monthOf(order.closed_at),
    // Whether the payment partner checked the buyer's identity. Nothing else about the buyer.
    buyer_verified: Boolean(order.buyer_party_id),
    seller: {
      business_name: seller.business_name,
      badge: badgeFor(ctx.config, seller, history),
      photo_url: await publicSellerPhoto(ctx, seller),
      completed: history.completed,
      since: seller.created_at,
    },
  };
}

// The seller's choice: may buyers put the listing photo on their receipts?
export async function setBuyerPhotoOk(ctx, seller, input) {
  const ok = input.ok !== false;
  await run(ctx.env, 'UPDATE sellers SET buyer_photo_ok = ? WHERE id = ?', ok ? 1 : 0, seller.id);
  return { on: ctx.config.buyerReceipts, ok };
}
