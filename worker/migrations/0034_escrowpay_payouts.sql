-- EscrowPay: a release only moves money into TrustGap's EscrowPay wallet; the seller (or, while live
-- refunds to the original transfer aren't available, the buyer) is then paid from the wallet with a
-- payout. The release is made once per ledger row, so a retried payout never releases twice.
ALTER TABLE ledger ADD COLUMN escrow_release_id TEXT;

-- An unpaid order's EscrowPay transaction is cancelled when the order times out. If the buyer comes
-- back to pay, a new transaction is made (this count keeps its Idempotency-Key new).
ALTER TABLE orders ADD COLUMN escrow_txn_attempt INTEGER NOT NULL DEFAULT 0;

-- A seller settling what they owe from their dashboard, by bank transfer to an account number for
-- that payment only (an EscrowPay transaction whose whole amount goes to TrustGap's wallet).
ALTER TABLE debt_payments ADD COLUMN escrow_txn_id TEXT;
ALTER TABLE debt_payments ADD COLUMN charge INTEGER;
ALTER TABLE debt_payments ADD COLUMN bank_name TEXT;
ALTER TABLE debt_payments ADD COLUMN account_number TEXT;
ALTER TABLE debt_payments ADD COLUMN account_name TEXT;
ALTER TABLE debt_payments ADD COLUMN expires_at TEXT;
ALTER TABLE debt_payments ADD COLUMN test_url TEXT;
CREATE INDEX IF NOT EXISTS debt_payments_escrow ON debt_payments(escrow_txn_id);
