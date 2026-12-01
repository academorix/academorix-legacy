import { describe, expect, it } from "vitest";

import { sessionInOrganizationScope } from "../actions/org-sign-out-scope";

/*
 * "Sign everyone out now" ends sessions of this organization's realms only (CTO ruling b;
 * org-sign-out-scope.ts): authority sessions and other organizations' or academies' sessions
 * survive.
 */

const scope = { accountId: "acc_elite", academyIds: ["ten_north", "ten_south"] };

describe("which sessions sign everyone out ends", () => {
  it("the organization's own host and its academies' hosts", () => {
    expect(sessionInOrganizationScope("organization", "acc_elite", scope)).toBe(true);
    expect(sessionInOrganizationScope("academy", "ten_north", scope)).toBe(true);
    expect(sessionInOrganizationScope("academy", "ten_south", scope)).toBe(true);
  });

  it("the members' platform sessions (no realm)", () => {
    expect(sessionInOrganizationScope(null, null, scope)).toBe(true);
  });

  it("never an authority's session", () => {
    expect(sessionInOrganizationScope("authority", "aut_nysa", scope)).toBe(false);
    expect(sessionInOrganizationScope("authority", null, scope)).toBe(false);
  });

  it("never another organization's host, or an academy outside this organization", () => {
    expect(sessionInOrganizationScope("organization", "acc_other", scope)).toBe(false);
    expect(sessionInOrganizationScope("organization", null, scope)).toBe(false);
    expect(sessionInOrganizationScope("academy", "ten_elsewhere", scope)).toBe(false);
    expect(sessionInOrganizationScope("academy", null, scope)).toBe(false);
  });

  it("never a realm kind it does not know", () => {
    expect(sessionInOrganizationScope("ops", "x", scope)).toBe(false);
  });
});
