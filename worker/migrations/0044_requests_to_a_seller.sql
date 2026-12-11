-- A buyer request started from a seller's trust profile goes to that seller only: TrustGap tells them
-- directly, and no other seller can fill it in.
ALTER TABLE deal_requests ADD COLUMN for_seller_id INTEGER;
