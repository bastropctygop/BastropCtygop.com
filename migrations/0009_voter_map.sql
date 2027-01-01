-- Private voter-map storage, upload history, and access audit.
-- Applied once, when schema_version is below 9.
-- Chunks stay under D1's 2 MB row limit and 100 KB statement limit.

CREATE TABLE IF NOT EXISTS voter_map_uploads (
  id TEXT PRIMARY KEY,
  as_of TEXT NOT NULL,
  voter_count INTEGER NOT NULL,
  precinct_counts TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_by_user_id TEXT,
  current INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS voter_map_chunks (
  upload_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (upload_id, object_key, chunk_index)
);

CREATE TABLE IF NOT EXISTS voter_map_audit (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT NOT NULL,
  precinct TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voter_map_audit_created ON voter_map_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_voter_map_uploads_current ON voter_map_uploads (current, uploaded_at DESC);
