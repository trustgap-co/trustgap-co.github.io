-- EscrowPay (bank-held funds at Rubies MFB): verified parties, one escrow transaction per order,
-- signed webhook events, and sellers who trade as a registered business.
ALTER TABLE sellers ADD COLUMN seller_type TEXT NOT NULL DEFAULT 'individual';  -- individual | business
ALTER TABLE sellers ADD COLUMN cac_number TEXT;
ALTER TABLE sellers ADD COLUMN cac_company_type TEXT;                           -- rc | bn | it | lp | llp
ALTER TABLE sellers ADD COLUMN verified_business_name TEXT;
ALTER TABLE sellers ADD COLUMN escrow_party_id TEXT;                            -- PAR_… at EscrowPay
ALTER TABLE sellers ADD COLUMN escrow_payout_account_id TEXT;                   -- PAC_… at EscrowPay
ALTER TABLE sellers ADD COLUMN escrow_payout_account_for TEXT;                  -- the account number it was made for

ALTER TABLE orders ADD COLUMN escrow_txn_id TEXT;                               -- TXN_… at EscrowPay
ALTER TABLE orders ADD COLUMN buyer_party_id TEXT;
CREATE INDEX IF NOT EXISTS orders_escrow_txn ON orders(escrow_txn_id);

-- Buyers verified once (NIN or BVN with date of birth), remembered by phone number. No raw NIN/BVN.
CREATE TABLE IF NOT EXISTS escrow_buyers (
  phone TEXT PRIMARY KEY,
  party_id TEXT NOT NULL,
  verified_name TEXT,
  id_type TEXT,
  created_at TEXT NOT NULL
);

-- Every signed webhook EscrowPay sends, once (EscrowPay-Event-Id), with how it was handled.
CREATE TABLE IF NOT EXISTS escrowpay_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  object_id TEXT,
  delivery_id TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  error TEXT
);
