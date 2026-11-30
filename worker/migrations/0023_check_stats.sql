-- Deal safety check: how many people met each character this week (counts only, nothing typed).
CREATE TABLE IF NOT EXISTS check_stats (
  week TEXT NOT NULL,      -- Monday of the week, Lagos time (YYYY-MM-DD)
  villain TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week, villain)
);
