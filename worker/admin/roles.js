/** Account roles. A user may hold more than one. Admin wins when a single label is still required. */
export const ACCOUNT_ROLE_ORDER = ["admin", "event_coordinator", "precinct_chair"];

export const ACCOUNT_ROLES = [
  { value: "admin", label: "Admin" },
  { value: "event_coordinator", label: "Event Coordinator" },
  { value: "precinct_chair", label: "Precinct chair" },
];

/**
 * @param {{ roleIds?: string[], roleId?: string } | null | undefined} session
 * @param {string} role
 */
export function hasRole(session, role) {
  const roles = session?.roleIds;
  if (Array.isArray(roles) && roles.length) return roles.includes(role);
  return session?.roleId === role;
}

/**
 * @param {string[]} roleIds
 */
export function sortRoles(roleIds) {
  const unique = [...new Set(roleIds.filter(Boolean))];
  unique.sort((a, b) => {
    const ai = ACCOUNT_ROLE_ORDER.indexOf(a);
    const bi = ACCOUNT_ROLE_ORDER.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  return unique;
}

/**
 * @param {string[]} roleIds
 */
export function primaryRole(roleIds) {
  const sorted = sortRoles(roleIds);
  return sorted[0] || "";
}
