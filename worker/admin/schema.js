/**
 * Applies migrations/0001_admin.sql on every fresh isolate, then
 * migrations/0002_user_accounts.sql once schema_version is still below 2.
 */
import schemaSql from "../../migrations/0001_admin.sql";
import userAccountSql from "../../migrations/0002_user_accounts.sql";

export const SCHEMA_SQL = schemaSql;
export const USER_ACCOUNT_SQL = userAccountSql;

let ready = false;

/**
 * Split on semicolons that end a line. The migration file has no semicolons inside strings.
 * @param {string} sql
 */
export function splitSql(sql) {
  /** @type {string[]} */
  const statements = [];
  /** @type {string[]} */
  let current = [];
  for (const line of String(sql).split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("--")) continue;
    current.push(line);
    if (trimmed.endsWith(";")) {
      const statement = current.join("\n").trim().replace(/;\s*$/, "").trim();
      if (statement) statements.push(statement);
      current = [];
    }
  }
  const tail = current.join("\n").trim().replace(/;\s*$/, "").trim();
  if (tail) statements.push(tail);
  return statements;
}

/**
 * @param {D1Database} db
 */
export async function ensureSchema(db) {
  if (ready) return;
  for (const statement of splitSql(SCHEMA_SQL)) {
    await db.prepare(statement).run();
  }
  const row = await db.prepare("SELECT MAX(version) AS version FROM schema_version").first();
  if (Number(row?.version || 0) < 2) {
    for (const statement of splitSql(USER_ACCOUNT_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (2, ?)")
      .bind(new Date().toISOString())
      .run();
  }
  ready = true;
}
