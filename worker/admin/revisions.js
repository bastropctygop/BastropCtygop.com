/**
 * Append-only change history. Callers never remove these rows.
 * @param {D1Database} db
 * @param {{ entityType: string, entityId: string, action: string, actor: { name: string, userId?: string | null }, before: unknown, after: unknown }} entry
 */
export function revisionStatement(db, entry) {
  return db
    .prepare(
      `INSERT INTO revisions (
        id, entity_type, entity_id, action, actor_name, actor_user_id, before_json, after_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      entry.entityType,
      entry.entityId,
      entry.action,
      entry.actor.name,
      entry.actor.userId || null,
      entry.before == null ? null : JSON.stringify(entry.before),
      entry.after == null ? null : JSON.stringify(entry.after),
      new Date().toISOString(),
    );
}
