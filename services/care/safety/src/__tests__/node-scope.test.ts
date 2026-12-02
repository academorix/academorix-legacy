import { describe, expect, it } from "vitest";

import { academyRootOf, requireOnNode } from "../../../../platform/service-kit/authz";
import { authAs, grant } from "../../../../platform/service-kit/testing";

/*
 * Safeguarding cases on the case's own node (ACA-2649, CTO 28 Nov): `updateSafeguardingCase`
 * asks the rota's permissions on the case athlete's scope path (the academy root for a concern
 * with no athlete); a DSL grant on North reaches North's cases only, South's are not found, and
 * the people a case names keep their access.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });
const notFound = () => new Error("not found");

describe("the case's node", () => {
  it("a North DSL updates North's cases, not South's", () => {
    const north = as("dsl", NORTH);
    expect(() =>
      requireOnNode(north, "safeguarding.cases.read", `${NORTH}.u10`, notFound),
    ).not.toThrow();
    expect(() => requireOnNode(north, "safeguarding.cases.read", `${SOUTH}.u10`, notFound)).toThrow(
      "not found",
    );
  });

  it("a concern with no athlete is the academy root's: a branch DSL doesn't reach it", () => {
    const north = as("dsl", NORTH);
    expect(() =>
      requireOnNode(north, "safeguarding.cases.read", academyRootOf(north), notFound),
    ).toThrow();
    const rootDsl = as("dsl", ROOT);
    expect(() =>
      requireOnNode(rootDsl, "safeguarding.cases.read", academyRootOf(rootDsl), notFound),
    ).not.toThrow();
  });
});
