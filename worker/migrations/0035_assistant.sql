-- The TrustGap assistant: what people ask it (masked: no names, numbers or emails), for Admin, so the
-- team can see what confuses people. Kept 90 days, then deleted by the timer.
CREATE TABLE IF NOT EXISTS assistant_questions (
  id INTEGER PRIMARY KEY,
  page TEXT NOT NULL,
  question TEXT NOT NULL,
  verdict TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assistant_questions_created ON assistant_questions(created_at);
