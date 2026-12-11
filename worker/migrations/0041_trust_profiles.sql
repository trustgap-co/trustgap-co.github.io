-- Trust profiles (TRUST_PROFILES = on): a public page for each verified seller at
-- trustgap.co/s/<handle>, with their photo, verified name, badge, record and recent receipts.
-- No phone numbers or bank details. The seller picks the handle.
ALTER TABLE sellers ADD COLUMN profile_handle TEXT;
ALTER TABLE sellers ADD COLUMN profile_handle_set_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sellers_profile_handle ON sellers (profile_handle);
