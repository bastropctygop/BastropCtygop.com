/**
 * Applies migrations/0001_admin.sql on every fresh isolate, then
 * migrations/0002_user_accounts.sql once schema_version is still below 2,
 * then migrations/0003_intake.sql once schema_version is still below 3,
 * then migrations/0004_coordinator.sql once schema_version is still below 4,
 * then migrations/0005_user_roles.sql once schema_version is still below 5,
 * then migrations/0006_event_signups.sql once schema_version is still below 6,
 * then migrations/0007_availability.sql once schema_version is still below 7,
 * then migrations/0008_possible_spam.sql once schema_version is still below 8,
 * then migrations/0009_voter_map.sql once schema_version is still below 9.
 */
import schemaSql from "../../migrations/0001_admin.sql";
import userAccountSql from "../../migrations/0002_user_accounts.sql";
import intakeSql from "../../migrations/0003_intake.sql";
import coordinatorSql from "../../migrations/0004_coordinator.sql";
import userRolesSql from "../../migrations/0005_user_roles.sql";
import eventSignupsSql from "../../migrations/0006_event_signups.sql";
import availabilitySql from "../../migrations/0007_availability.sql";
import possibleSpamSql from "../../migrations/0008_possible_spam.sql";
import voterMapSql from "../../migrations/0009_voter_map.sql";

export const SCHEMA_SQL = schemaSql;
export const USER_ACCOUNT_SQL = userAccountSql;
export const INTAKE_SQL = intakeSql;
export const COORDINATOR_SQL = coordinatorSql;
export const USER_ROLES_SQL = userRolesSql;
export const EVENT_SIGNUPS_SQL = eventSignupsSql;
export const AVAILABILITY_SQL = availabilitySql;
export const POSSIBLE_SPAM_SQL = possibleSpamSql;
export const VOTER_MAP_SQL = voterMapSql;

let ready = false;

/** Used by tests that open a fresh in-memory database. */
export function resetSchemaCache() {
  ready = false;
}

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
  let version = Number(row?.version || 0);
  if (version < 2) {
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
    version = 2;
  }
  if (version < 3) {
    for (const statement of splitSql(INTAKE_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (3, ?)")
      .bind(new Date().toISOString())
      .run();
    version = 3;
  }
  if (version < 4) {
    for (const statement of splitSql(COORDINATOR_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (4, ?)")
      .bind(new Date().toISOString())
      .run();
    version = 4;
  }
  if (version < 5) {
    for (const statement of splitSql(USER_ROLES_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (5, ?)")
      .bind(new Date().toISOString())
      .run();
    version = 5;
  }
  if (version < 6) {
    for (const statement of splitSql(EVENT_SIGNUPS_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (6, ?)")
      .bind(new Date().toISOString())
      .run();
    version = 6;
  }
  if (version < 7) {
    for (const statement of splitSql(AVAILABILITY_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (7, ?)")
      .bind(new Date().toISOString())
      .run();
    version = 7;
  }
  if (version < 8) {
    for (const statement of splitSql(POSSIBLE_SPAM_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (8, ?)")
      .bind(new Date().toISOString())
      .run();
    version = 8;
  }
  if (version < 9) {
    for (const statement of splitSql(VOTER_MAP_SQL)) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/duplicate column|already exists/i.test(message)) throw error;
      }
    }
    await db
      .prepare("INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (9, ?)")
      .bind(new Date().toISOString())
      .run();
  }
  ready = true;
}
