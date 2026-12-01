import { describe, expect, it } from "vitest";

import { academyRootOf, can } from "../../../../../../platform/service-kit/authz";
import { authAs, grant } from "../../../../../../platform/service-kit/testing";

/*
 * The academy's website and consent ledger are the academy root's (ACA-2649, CTO 28 Nov):
 * staging, publishing and discarding site teams, minting a preview, and recording a person's
 * marketing consent need their permission on the root; a North branch admin is refused.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("site and consent writes on the academy root", () => {
  it("an admin on the root edits the site and records consent; a North branch admin does not", () => {
    const rootAdmin = as("admin", ROOT);
    const northAdmin = as("admin", NORTH);
    for (const key of ["site.content.edit", "marketing.manage", "registrations.review"] as const) {
      expect(can(rootAdmin, key, academyRootOf(rootAdmin))).toBe(true);
      expect(can(northAdmin, key, academyRootOf(northAdmin))).toBe(false);
    }
  });
});
