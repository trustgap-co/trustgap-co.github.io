-- When this member's row went to the Early access tab of the leads sheet (through Make), so a second
-- early-access form from the same person doesn't add a second row. Members from before this change are
-- taken as already sent.
ALTER TABLE early_access ADD COLUMN sheet_sent_at TEXT;
UPDATE early_access SET sheet_sent_at = created_at WHERE sheet_sent_at IS NULL;
