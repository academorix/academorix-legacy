import { describe, expect, it } from "vitest";

import { academyRootOf, can } from "../../../../../service-kit/authz";
import { authAs, grant } from "../../../../../service-kit/testing";

/*
 * The academy's media library is the academy root's (ACA-2649, CTO 28 Nov): taking an item down
 * or copying one needs `media.manage` on the root, so an admin of the North branch is refused.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("the media library node", () => {
  it("an admin on the root manages it; a North branch admin does not", () => {
    const rootAdmin = as("admin", ROOT);
    const northAdmin = as("admin", NORTH);
    expect(can(rootAdmin, "media.manage", academyRootOf(rootAdmin))).toBe(true);
    expect(can(northAdmin, "media.manage", academyRootOf(northAdmin))).toBe(false);
  });
});
