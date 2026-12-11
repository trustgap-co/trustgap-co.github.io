-- Buyer receipts (BUYER_RECEIPTS = on): after a completed order, the buyer can share a picture saying
-- they bought safely with TrustGap. Price and delivery state are hidden unless the buyer shows them,
-- and the check page shows only the month. Sellers can stop buyers using their listing photo.
ALTER TABLE orders ADD COLUMN buyer_receipt_code TEXT;
ALTER TABLE orders ADD COLUMN buyer_receipt_item TEXT;
ALTER TABLE orders ADD COLUMN buyer_receipt_show_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN buyer_receipt_show_state INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN buyer_receipt_created_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_buyer_receipt_code ON orders (buyer_receipt_code);
ALTER TABLE sellers ADD COLUMN buyer_photo_ok INTEGER NOT NULL DEFAULT 1;
