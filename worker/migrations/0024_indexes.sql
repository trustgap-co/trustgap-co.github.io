-- Indexes so the busiest queries stop reading whole tables as the data grows (D1 free plan: 5 million
-- rows read a day). Each one matches a query the Worker runs often.
-- The timer that expires open links (every 5 minutes) and the seller's open/expired links.
CREATE INDEX IF NOT EXISTS deals_status_expiry ON deals(status, expires_at);
-- Early-access code checks on every price preview (only links and orders that used a code).
CREATE INDEX IF NOT EXISTS deals_promo ON deals(promo_code) WHERE promo_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_promo ON orders(promo_code, buyer_phone) WHERE promo_code IS NOT NULL;
-- An order's dispute, messages, tasks and its deal's orders.
CREATE INDEX IF NOT EXISTS disputes_order ON disputes(order_id);
CREATE INDEX IF NOT EXISTS outbox_order ON outbox(order_id);
CREATE INDEX IF NOT EXISTS tasks_order ON tasks(order_id);
CREATE INDEX IF NOT EXISTS orders_deal ON orders(deal_id);
-- Timers: deliveries waiting to auto-release, unpaid checkouts, unshipped orders.
CREATE INDEX IF NOT EXISTS orders_status_times ON orders(status, inspection_ends_at, ship_by);
-- Payout and refund retries, and the ledger by kind.
CREATE INDEX IF NOT EXISTS ledger_kind_status ON ledger(kind, status);
-- Returns the courier is still carrying.
CREATE INDEX IF NOT EXISTS returns_kind_status ON returns(kind, status);
