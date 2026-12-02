import { describe, expect, it } from "vitest";

import { academyRootOf, can } from "../../../../../service-kit/authz";
import { authAs, grant } from "../../../../../service-kit/testing";

/*
 * Marking an announcement read (ACA-2649, CTO 28 Nov): a sender who was not a recipient learns of
 * an announcement only with `announcements.send` on the academy root (an audience names nodes by
 * id); a branch manager on North gets not_found for one they did not receive.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("announcement senders on the academy root", () => {
  it("a North branch manager sends on North but is no academy-wide sender", () => {
    const north = as("branch_manager", NORTH);
    expect(can(north, "announcements.send", NORTH)).toBe(true);
    expect(can(north, "announcements.send", academyRootOf(north))).toBe(false);
    const owner = as("owner", ROOT);
    expect(can(owner, "announcements.send", academyRootOf(owner))).toBe(true);
  });
});
