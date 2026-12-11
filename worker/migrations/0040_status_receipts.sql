-- Status receipts (STATUS_RECEIPTS = on): a seller can share a picture of a completed order on WhatsApp
-- Status or Instagram Stories. Its code opens trustgap.co/receipt.html?c=<code>, which shows the real
-- facts, so an edited or made-up receipt is easy to catch. Nothing about the buyer is shown.
ALTER TABLE orders ADD COLUMN receipt_code TEXT;
ALTER TABLE orders ADD COLUMN receipt_item TEXT;          -- what the seller chose to call the item
ALTER TABLE orders ADD COLUMN receipt_show_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN receipt_created_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_receipt_code ON orders (receipt_code);
