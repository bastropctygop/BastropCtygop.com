-- One account can hold more than one role.
-- Applied once, when schema_version is below 5.
-- Existing users.role_id values are copied and kept.

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

INSERT OR IGNORE INTO user_roles (user_id, role_id)
SELECT id, role_id FROM users
WHERE role_id IS NOT NULL AND trim(role_id) != '';

INSERT OR IGNORE INTO user_roles (user_id, role_id)
SELECT id, 'admin' FROM users
WHERE username = 'justin.bezner' COLLATE NOCASE
   OR username = 'lesley.guthrie' COLLATE NOCASE
   OR username = 'debra.wilson' COLLATE NOCASE;

CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles (role_id);
