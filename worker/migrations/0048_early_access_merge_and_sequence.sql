-- Merging two early-access entries for one person (a WhatsApp number in one form, only an email in
-- another): the second entry is kept, emptied, pointing at the first, so its invite code still works.
ALTER TABLE early_access ADD COLUMN merged_into INTEGER REFERENCES early_access(id);
ALTER TABLE early_access ADD COLUMN merged_at TEXT;
-- The early-access email sequence, stopped for one person by the team.
ALTER TABLE early_access ADD COLUMN sequence_stopped_at TEXT;
ALTER TABLE early_access ADD COLUMN sequence_stopped_by TEXT;

-- The emails the admin writes for the sequence, in order. Each goes `wait_days` after the previous
-- sequence email (the first: after joining), to members whose role matches `audience`.
CREATE TABLE IF NOT EXISTS ea_sequence_steps (
  id INTEGER PRIMARY KEY,
  position INTEGER NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  wait_days INTEGER NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all', -- all | seller | buyer
  active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
-- Which member got which step, so nobody gets the same email twice.
CREATE TABLE IF NOT EXISTS ea_sequence_sends (
  id INTEGER PRIMARY KEY,
  step_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  outbox_id INTEGER,
  sent_at TEXT NOT NULL,
  UNIQUE (step_id, member_id)
);
CREATE INDEX IF NOT EXISTS ea_sequence_sends_member ON ea_sequence_sends(member_id, sent_at);
CREATE INDEX IF NOT EXISTS ea_sequence_sends_sent ON ea_sequence_sends(sent_at);
