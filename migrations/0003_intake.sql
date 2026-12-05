-- Public event requests and volunteer sign-ups.
-- Applied once, when schema_version is below 3.
-- Rows are kept. Remove sets struck = 1.

CREATE TABLE IF NOT EXISTS event_requests (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending',
  submitter_name TEXT NOT NULL,
  submitter_email TEXT NOT NULL,
  submitter_phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_end_date TEXT NOT NULL DEFAULT '',
  event_time TEXT NOT NULL,
  location TEXT NOT NULL,
  address TEXT NOT NULL,
  description TEXT NOT NULL,
  registration_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  event_id TEXT,
  decline_reason TEXT NOT NULL DEFAULT '',
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS volunteer_signups (
  id TEXT PRIMARY KEY,
  person_id TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  precinct TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  comments TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS form_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  form_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_event_requests_status ON event_requests (status, struck, created_at);
CREATE INDEX IF NOT EXISTS idx_volunteer_signups_status ON volunteer_signups (status, struck, created_at);
CREATE INDEX IF NOT EXISTS idx_volunteer_signups_person ON volunteer_signups (person_id);
CREATE INDEX IF NOT EXISTS idx_form_attempts_ip ON form_attempts (form_name, ip_hash, created_at);

INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by) VALUES
  ('intake_emails_enabled', '0', '1970-01-01T00:00:00.000Z', 'system');
