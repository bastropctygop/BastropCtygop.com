import { getPerson } from "./data.js";
import { hasRole } from "./roles.js";
import { EXPECTED_PRECINCTS } from "./voter-map-data.js";

/**
 * Decide which voter slice this session may receive.
 * A chair cannot widen access by changing the precinct query.
 * @param {{ db: D1Database, session: any }} ctx
 * @param {string | null} requested
 */
export async function voterScope(ctx, requested) {
  if (!hasRole(ctx.session, "admin") && !hasRole(ctx.session, "precinct_chair")) {
    return { error: "forbidden" };
  }
  if (hasRole(ctx.session, "admin")) {
    if (!requested || requested === "all") return { precinct: "all", admin: true };
    if (!EXPECTED_PRECINCTS.includes(requested)) return { error: "unknown" };
    return { precinct: requested, admin: true };
  }
  if (!ctx.session.personId) return { noPrecinct: true };
  const person = await getPerson(ctx.db, ctx.session.personId);
  const precinct = String(person?.precinct || "").trim();
  if (!precinct) return { noPrecinct: true };
  if (requested && requested !== precinct) return { error: "forbidden" };
  return { precinct, admin: false };
}
