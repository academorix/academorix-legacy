import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../lib/testing";
import { editsOthersReports, reportNode } from "./endpoints";

/*
 * Report writes on a node (ACA-2649, CTO 28 Nov): a run, export or schedule checks its permission
 * on the report's node (the caller's active scope inside their grants, else their own grant's),
 * never "held anywhere"; someone else's saved report or schedule is the academy root's to change.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) => ({
  ...authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` }),
  tenantID: TENANT,
});

describe("reportNode", () => {
  it("is the caller's own grant, or their active scope when it lies inside their grants", () => {
    const north = as("branch_manager", NORTH);
    expect(reportNode(north, "reports.view")).toBe(NORTH);
    expect(reportNode({ ...north, activeScopePath: `${NORTH}.u10` }, "reports.view")).toBe(
      `${NORTH}.u10`,
    );
    // An active scope outside the grants is never honoured.
    expect(reportNode({ ...north, activeScopePath: SOUTH }, "reports.view")).toBe(NORTH);
  });

  it("is '' for a caller who holds the permission nowhere (so it holds nowhere)", () => {
    expect(reportNode(as("guardian", ROOT), "reports.export")).toBe("");
  });
});

describe("editsOthersReports", () => {
  it("on the academy root only: a branch admin can't change another member's saved report", () => {
    expect(editsOthersReports(as("admin", ROOT))).toBe(true);
    expect(editsOthersReports(as("admin", NORTH))).toBe(false);
  });
});
