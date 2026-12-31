-- Typical weekly availability for office-shift matching.
-- Applied once, when schema_version is below 7.
-- Remove keeps the row and marks it struck.

ALTER TABLE people ADD COLUMN no_shift_emails INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS person_availability (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  weekday INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_person_availability_person
  ON person_availability (person_id, struck);
