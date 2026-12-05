/**
 * Applies migrations/0001_admin.sql. Safe to run on every request.
 */
import schemaSql from "../../migrations/0001_admin.sql";

export const SCHEMA_SQL = schemaSql;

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
  const statements = splitSql(SCHEMA_SQL);
  for (const statement of statements) {
    await db.prepare(statement).run();
  }
  ready = true;
}
