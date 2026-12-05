-- BCRP staff database.
-- The Worker applies this file on the first admin, RSVP, or cron request.
-- Statements are idempotent. Rows are kept and marked struck through instead of being removed.
-- "Delete" in the app sets struck = 1 and keeps the row.

CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  person_id TEXT,
  display_name TEXT NOT NULL,
  role_id TEXT NOT NULL,
  login_kind TEXT NOT NULL DEFAULT 'shared',
  password_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  precinct TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'volunteer',
  trained INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL DEFAULT '',
  owner_id TEXT,
  minutes TEXT NOT NULL DEFAULT '',
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS slots (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  role TEXT NOT NULL,
  needed INTEGER NOT NULL DEFAULT 1,
  default_hours REAL,
  notes TEXT NOT NULL DEFAULT '',
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS signups (
  id TEXT PRIMARY KEY,
  slot_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'signed_up',
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  response TEXT NOT NULL DEFAULT 'none',
  responded_at TEXT,
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hours (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  source_signup_id TEXT,
  event_id TEXT,
  hours REAL NOT NULL,
  worked_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  auto INTEGER NOT NULL DEFAULT 0,
  struck INTEGER NOT NULL DEFAULT 0,
  struck_at TEXT,
  struck_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS revisions (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_user_id TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  succeeded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_log (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  recipient_email TEXT NOT NULL,
  person_id TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role_id);
CREATE INDEX IF NOT EXISTS idx_people_name ON people (name);
CREATE INDEX IF NOT EXISTS idx_events_starts ON events (starts_at);
CREATE INDEX IF NOT EXISTS idx_events_owner ON events (owner_id);
CREATE INDEX IF NOT EXISTS idx_slots_event ON slots (event_id);
CREATE INDEX IF NOT EXISTS idx_signups_slot ON signups (slot_id);
CREATE INDEX IF NOT EXISTS idx_signups_person ON signups (person_id);
CREATE INDEX IF NOT EXISTS idx_invites_event ON invites (event_id);
CREATE INDEX IF NOT EXISTS idx_invites_person ON invites (person_id);
CREATE INDEX IF NOT EXISTS idx_hours_person ON hours (person_id, worked_on);
CREATE INDEX IF NOT EXISTS idx_hours_source ON hours (source_signup_id);
CREATE INDEX IF NOT EXISTS idx_revisions_entity ON revisions (entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_login_ip ON login_attempts (ip, created_at);

INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (1, '1970-01-01T00:00:00.000Z');

INSERT OR IGNORE INTO roles (id, name, description) VALUES
  ('admin', 'Admin', 'Full access. The shared office password signs in as this role.'),
  ('precinct_chair', 'Precinct chair', 'Reserved for a later per-chair login. The shared password does not use this role.');

INSERT OR IGNORE INTO users (
  id, person_id, display_name, role_id, login_kind, password_hash, active, created_at, updated_at
) VALUES (
  'shared-admin', NULL, 'Admin', 'admin', 'shared', NULL, 1,
  '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z'
);

INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by) VALUES
  ('emails_enabled', '0', '1970-01-01T00:00:00.000Z', 'system');
