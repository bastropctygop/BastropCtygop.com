-- Event Coordinator accounts and an email address on each login.
-- Applied once, when schema_version is below 4.

ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';

INSERT OR IGNORE INTO roles (id, name, description) VALUES (
  'event_coordinator',
  'Event coordinator',
  'Can review the dashboard, calendar, and event requests. Cannot manage users or settings.'
);

UPDATE users SET email = 'justin.bcrp@yahoo.com'
WHERE username = 'justin.bezner' COLLATE NOCASE;

UPDATE users SET email = 'lesleygguthrie@gmail.com'
WHERE username = 'lesley.guthrie' COLLATE NOCASE AND (email IS NULL OR email = '');

UPDATE users SET email = 'villernc1@yahoo.com'
WHERE username = 'debra.wilson' COLLATE NOCASE AND (email IS NULL OR email = '');
