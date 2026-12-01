import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DASHBOARD_SHARE_AVAILABLE,
  SHARE_ROLES,
  isShareRole,
  normalizeShareRoles,
  toggleShareRole,
} from "../dashboard-share-model";

describe("dashboard share", () => {
  it("is not available until the server has a store", () => {
    assert.equal(DASHBOARD_SHARE_AVAILABLE, false);
  });
  it("toggles a role in and out, in the standard order", () => {
    const a = toggleShareRole([], "finance");
    const b = toggleShareRole(a, "coach");
    assert.deepEqual(b, ["coach", "finance"]);
    assert.deepEqual(toggleShareRole(b, "coach"), ["finance"]);
  });
  it("cleans a stored list to known roles", () => {
    assert.deepEqual(normalizeShareRoles(["finance", "x", "owner", "owner"]), ["owner", "finance"]);
    assert.deepEqual(normalizeShareRoles("nope"), []);
    assert.ok(SHARE_ROLES.every(isShareRole));
    assert.equal(isShareRole("medical"), false);
  });
});
