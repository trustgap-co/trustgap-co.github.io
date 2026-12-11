-- Buyer-started deals: a buyer verifies themselves and sends the seller a request link; the seller
-- fills in the item and the deal link goes back to the buyer to pay (BUYER_REQUESTS = on).
CREATE TABLE IF NOT EXISTS deal_requests (
  id INTEGER PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,            -- the seller's link: /seller/request.html?r=<token>
  buyer_key_hash TEXT NOT NULL UNIQUE,   -- sha256 of the buyer's private key (their status page and pay link)
  buyer_key_enc TEXT NOT NULL,           -- the key itself, encrypted, to text them their pay link later
  item_title TEXT NOT NULL,
  agreed_price INTEGER NOT NULL,         -- kobo, what the buyer says was agreed
  note TEXT,
  seller_hint TEXT,                      -- who the buyer is buying from (page or business name)
  buyer_name TEXT NOT NULL,
  buyer_phone TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  buyer_party_id TEXT,                   -- EscrowPay party from the identity check at the start
  delivery_address TEXT NOT NULL,
  delivery_landmark TEXT,
  delivery_state TEXT NOT NULL,
  refund_bank_code TEXT NOT NULL,
  refund_bank_name TEXT NOT NULL,
  refund_account_enc TEXT NOT NULL,
  refund_account_last4 TEXT NOT NULL,
  refund_account_name TEXT NOT NULL,
  terms_accepted_at TEXT NOT NULL,
  marketing_opt_in_at TEXT,
  status TEXT NOT NULL DEFAULT 'open',   -- open, filled, cancelled (expired is worked out from expires_at)
  seller_id INTEGER,
  deal_id INTEGER,
  filled_at TEXT,
  cancelled_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deal_requests_phone ON deal_requests (buyer_phone, created_at);
ALTER TABLE deals ADD COLUMN request_id INTEGER;
