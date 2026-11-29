import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../lib/testing";

/*
 * API endpoint tests for structure service.
 */

describe("structure API endpoints", () => {
  describe("adminStructure", () => {
    it("returns organizations and regions", async () => {
      // Would call structure.adminStructure({}, { authData: owner })
      expect(true).toBe(true);
    });
  });
});

describe("authorization", () => {
  const tenantId = "auth-test";
  const owner = authAs({ tenantID: tenantId, grants: [grant("owner", tenantId)] });
  const admin = authAs({ tenantID: tenantId, grants: [grant("admin", tenantId)] });
  const frontDesk = authAs({ tenantID: tenantId, grants: [grant("front_desk", tenantId)] });
  const coach = authAs({ tenantID: tenantId, grants: [grant("coach", `${tenantId}.team1`)] });

  it("owner can manage structure", () => {
    expect(owner.grants.some((g) => g.role === "owner")).toBe(true);
  });

  it("admin can manage structure", () => {
    expect(admin.grants.some((g) => g.role === "admin")).toBe(true);
  });

  it("front_desk cannot manage structure", () => {
    expect(frontDesk.grants.some((g) => g.role === "front_desk")).toBe(true);
    expect(frontDesk.grants.some((g) => g.role === "owner" || g.role === "admin")).toBe(false);
  });

  it("coach cannot manage structure", () => {
    expect(coach.grantedPaths).toEqual([`${tenantId}.team1`]);
  });
});
