CREATE TABLE IF NOT EXISTS lookups (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  context TEXT,
  explanation TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS turns (
  lookup_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY (lookup_id, seq)
);

CREATE TABLE IF NOT EXISTS word_flags (
  norm_text TEXT PRIMARY KEY,
  starred INTEGER NOT NULL DEFAULT 0,
  eudic_synced INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS review_state (
  norm_text TEXT PRIMARY KEY,
  reps INTEGER NOT NULL DEFAULT 0,
  interval_days REAL NOT NULL DEFAULT 0,
  ease REAL NOT NULL DEFAULT 2.5,
  due_at INTEGER NOT NULL DEFAULT 0,
  last_reviewed_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_lookups_created ON lookups(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lookups_norm ON lookups(LOWER(TRIM(text)));
CREATE INDEX IF NOT EXISTS idx_review_due ON review_state(due_at ASC);
