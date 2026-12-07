-- Staff sign-ups for a calendar event. One active row per person per event.
-- Applied once, when schema_version is below 6.
-- Cancel and remove keep the row and mark it struck so the person can sign up again.

CREATE TABLE IF NOT EXISTS event_signups (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_signups_active
  ON event_signups (event_id, user_id)
  WHERE struck = 0;

CREATE INDEX IF NOT EXISTS idx_event_signups_event ON event_signups (event_id, struck);
