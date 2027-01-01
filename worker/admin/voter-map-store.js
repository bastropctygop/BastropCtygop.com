/**
 * Private voter-map files live in D1 chunks. R2 is not enabled on this account.
 * Chunks stay under D1 statement and row limits. Callers must not log chunk bodies.
 */

const CHUNK = 60_000;

/**
 * @param {D1Database} db
 * @param {string} uploadId
 * @param {string} key
 * @param {string} text
 */
export async function putChunks(db, uploadId, key, text) {
  const statements = [];
  for (let index = 0, offset = 0; offset < text.length; index++, offset += CHUNK) {
    statements.push(
      db.prepare("INSERT INTO voter_map_chunks (upload_id, object_key, chunk_index, body) VALUES (?, ?, ?, ?)")
        .bind(uploadId, key, index, text.slice(offset, offset + CHUNK)),
    );
  }
  if (!text.length) {
    statements.push(
      db.prepare("INSERT INTO voter_map_chunks (upload_id, object_key, chunk_index, body) VALUES (?, ?, ?, ?)")
        .bind(uploadId, key, 0, ""),
    );
  }
  for (let i = 0; i < statements.length; i += 40) {
    await db.batch(statements.slice(i, i + 40));
  }
}

/**
 * @param {D1Database} db
 * @param {string} uploadId
 * @param {string} key
 */
export async function getChunks(db, uploadId, key) {
  const rows = await db
    .prepare("SELECT body FROM voter_map_chunks WHERE upload_id = ? AND object_key = ? ORDER BY chunk_index ASC")
    .bind(uploadId, key)
    .all();
  if (!rows.results?.length) return null;
  return rows.results.map((row) => row.body).join("");
}

/**
 * @param {D1Database} db
 */
export async function currentUpload(db) {
  return db.prepare("SELECT * FROM voter_map_uploads WHERE current = 1 ORDER BY uploaded_at DESC LIMIT 1").first();
}

/**
 * @param {D1Database} db
 * @param {string} uploadId
 */
export async function readJson(db, uploadId, key) {
  const text = await getChunks(db, uploadId, key);
  if (text == null) return null;
  return JSON.parse(text);
}

/**
 * @param {D1Database} db
 * @param {{ id: string, userId?: string | null, name: string, precinct: string, action: string }} entry
 */
export async function audit(db, entry) {
  await db
    .prepare("INSERT INTO voter_map_audit (id, user_id, user_name, precinct, action, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), entry.userId || null, entry.name, entry.precinct || "", entry.action, new Date().toISOString())
    .run();
}

/**
 * @param {D1Database} db
 */
export function recentAudit(db) {
  return db.prepare("SELECT user_name, precinct, action, created_at FROM voter_map_audit ORDER BY created_at DESC LIMIT 100").all()
    .then((result) => result.results || []);
}
