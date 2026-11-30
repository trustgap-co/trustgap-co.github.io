-- Pay by bank transfer: a temporary account number for each payment attempt (Flutterwave dynamic
-- virtual accounts). Every account keeps its own reference, so money sent to an older number is
-- still matched to its order.
ALTER TABLE orders ADD COLUMN pay_method TEXT;        -- 'transfer' or 'card' (the buyer's latest choice)
ALTER TABLE orders ADD COLUMN payment_review TEXT;    -- JSON list of payments that need a person (wrong amount, paid twice)

CREATE TABLE IF NOT EXISTS transfer_accounts (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  tx_ref TEXT NOT NULL UNIQUE,
  bank_name TEXT,
  account_number TEXT,
  account_name TEXT,
  amount INTEGER NOT NULL,
  provider_ref TEXT,
  status TEXT NOT NULL DEFAULT 'open',                -- open | paid | review
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS transfer_accounts_order ON transfer_accounts(order_id, id);
CREATE INDEX IF NOT EXISTS transfer_accounts_expiry ON transfer_accounts(status, expires_at);
