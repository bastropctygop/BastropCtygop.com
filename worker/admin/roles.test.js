import assert from "node:assert/strict";
import test from "node:test";
import { hasRole, primaryRole, sortRoles } from "./roles.js";

test("roles stay unique and Admin is listed first", () => {
  assert.deepEqual(sortRoles(["precinct_chair", "admin", "admin", "event_coordinator"]), [
    "admin",
    "event_coordinator",
    "precinct_chair",
  ]);
});

test("primary role prefers Admin when several roles are held", () => {
  assert.equal(primaryRole(["event_coordinator", "admin"]), "admin");
  assert.equal(primaryRole(["event_coordinator"]), "event_coordinator");
});

test("access checks the whole set, and an old single role still matches", () => {
  assert.equal(hasRole({ roleIds: ["admin", "event_coordinator"] }, "event_coordinator"), true);
  assert.equal(hasRole({ roleIds: ["event_coordinator"] }, "admin"), false);
  assert.equal(hasRole({ roleId: "admin" }, "admin"), true);
});
