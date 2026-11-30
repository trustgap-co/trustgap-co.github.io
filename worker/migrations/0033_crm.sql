-- Admin CRM. A contact is one person across TrustGap (seller, buyer, newsletter subscriber), keyed by
-- their phone number (+234…), or their email when there's no phone. The contacts themselves come from
-- the existing tables; these hold what staff add: notes and emails sent (activity), tags, follow-ups.
CREATE TABLE IF NOT EXISTS crm_activity (
  id INTEGER PRIMARY KEY,
  contact_key TEXT NOT NULL,
  kind TEXT NOT NULL,            -- note | email | follow_up | campaign | stage
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  ref_id INTEGER,                -- outbox id (email), task id (follow-up), announcement id (campaign)
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_activity_contact ON crm_activity(contact_key, id);

CREATE TABLE IF NOT EXISTS crm_tags (
  contact_key TEXT NOT NULL,
  tag TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (contact_key, tag)
);

-- Follow-ups are team tasks linked to a contact.
ALTER TABLE tasks ADD COLUMN contact_key TEXT;
CREATE INDEX IF NOT EXISTS tasks_contact ON tasks(contact_key, status);

-- Group emails from the CRM go out as announcements (email only) to a filtered list.
ALTER TABLE announcements ADD COLUMN segment TEXT;
