import { describe, expect, it } from "vitest";

import { academyRootOf, can } from "../../../../../../platform/service-kit/authz";
import { authAs, grant } from "../../../../../../platform/service-kit/testing";

/*
 * A staff member's career entries are the academy's HR record (ACA-2649, CTO 28 Nov): saving an
 * experience or an achievement needs `structure.edit` on the academy root, so a North branch
 * admin edits no staff file.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("career entries on the academy root", () => {
  it("an admin on the root edits them; a North branch admin does not", () => {
    const rootAdmin = as("admin", ROOT);
    const northAdmin = as("admin", NORTH);
    expect(can(rootAdmin, "structure.edit", academyRootOf(rootAdmin))).toBe(true);
    expect(can(northAdmin, "structure.edit", academyRootOf(northAdmin))).toBe(false);
  });
});
