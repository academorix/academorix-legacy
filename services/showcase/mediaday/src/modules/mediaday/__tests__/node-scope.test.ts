import { describe, expect, it } from "vitest";

import { requireOnNode } from "../../../../../../platform/service-kit/authz";
import { authAs, grant } from "../../../../../../platform/service-kit/testing";

/*
 * Media day portraits on the athlete's own node (ACA-2649, CTO 28 Nov): `requestPortrait` and
 * `cancelPortrait` check `mediaday.manage` on the athlete's scope path (people's answer); an
 * athlete of another branch is not found and no job is written or cancelled.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });
const notFound = () => new Error("not found");

describe("the athlete's node", () => {
  it("a North admin makes portraits of North's athletes, not South's", () => {
    const north = as("admin", NORTH);
    expect(() => requireOnNode(north, "mediaday.manage", `${NORTH}.u10`, notFound)).not.toThrow();
    expect(() => requireOnNode(north, "mediaday.manage", `${SOUTH}.u10`, notFound)).toThrow(
      "not found",
    );
    expect(() =>
      requireOnNode(as("owner", ROOT), "mediaday.manage", SOUTH, notFound),
    ).not.toThrow();
  });
});
