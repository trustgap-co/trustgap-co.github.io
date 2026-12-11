-- Invite-only soft launch: early-access members the admin lets in before launch; and their opt-out.
ALTER TABLE early_access ADD COLUMN access_granted_at TEXT;
ALTER TABLE early_access ADD COLUMN access_granted_by TEXT;
ALTER TABLE early_access ADD COLUMN unsubscribed_at TEXT;
