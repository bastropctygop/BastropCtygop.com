import { DatabaseSync } from "node:sqlite";

/**
 * Minimal D1 stand-in backed by node:sqlite, enough for schema setup and intake writes.
 */
export function memoryD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");

  function statement(sql, binds = []) {
    return {
      bind(...next) {
        return statement(sql, next);
      },
      async run() {
        const result = sqlite.prepare(sql).run(...binds);
        return { success: true, meta: { changes: Number(result.changes || 0) } };
      },
      async first() {
        return sqlite.prepare(sql).get(...binds) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...binds) };
      },
    };
  }

  return {
    prepare(sql) {
      return statement(sql);
    },
    async batch(statements) {
      const results = [];
      sqlite.exec("BEGIN");
      try {
        for (const item of statements) results.push(await item.run());
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
      return results;
    },
    exec(sql) {
      sqlite.exec(sql);
    },
  };
}
