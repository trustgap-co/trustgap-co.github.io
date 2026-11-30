-- Announcements to sellers, buyers and team members: banners on their pages, SMS and email.
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,              -- 'service' (everyone) or 'marketing' (opted-in only)
  audiences TEXT NOT NULL,         -- JSON list: sellers, buyers, team
  channels TEXT NOT NULL,          -- JSON list: banner, sms, email
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  sms TEXT,
  link_url TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ends_at TEXT,                    -- when the banner stops showing
  stopped_at TEXT,
  recipients INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS announcements_live ON announcements(ends_at);

ALTER TABLE outbox ADD COLUMN announcement_id INTEGER;
ALTER TABLE outbox ADD COLUMN email_body TEXT;    -- when the email says more than the SMS
ALTER TABLE outbox ADD COLUMN sms_route TEXT;   -- 'bulk' for marketing texts (KudiSMS promotional route)
CREATE INDEX IF NOT EXISTS outbox_announcement ON outbox(announcement_id, status);
