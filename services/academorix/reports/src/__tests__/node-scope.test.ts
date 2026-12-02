import { beforeAll, describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { editsOthersReports, reportNode } from "../modules/digests/actions/endpoints.action";
import { code, reportsWorld, type ReportsWorld } from "./test-world";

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

describe("saveReportSchedule on someone else's schedule", () => {
  let w: ReportsWorld;
  let savedId = "";
  let scheduleId = "";
  const body = (hour: number, recipientUserIds: string[]) => ({
    idempotencyKey: idem(),
    savedReportId: savedId,
    cadence: "weekly",
    weekday: 1,
    dayOfMonth: 1,
    hour,
    recipientUserIds,
    attachCsv: false,
    active: true,
  });
  const ownersSchedule = async () =>
    (await reports.reportSchedules({ authData: w.owner })).schedules.find(
      (s) => s.id === scheduleId,
    );

  beforeAll(async () => {
    w = await reportsWorld("rptnode");
    savedId = (
      await reports.saveReport(
        {
          idempotencyKey: idem(),
          name: "Node shared",
          key: "attendance",
          filters: { period: "4w" },
          shared: true,
        },
        { authData: w.owner },
      )
    ).id;
    scheduleId = (
      await reports.saveReportSchedule(body(7, [w.owner.userID]), { authData: w.owner })
    ).id;
  });

  it("a branch manager who can see the owner's schedule gets not_found; the row is unchanged", async () => {
    const seen = await reports.reportSchedules({ authData: w.branchManager });
    expect(seen.schedules.map((s) => s.id)).toContain(scheduleId);
    expect(
      await code(
        reports.saveReportSchedule(
          { ...body(9, [w.owner.userID, w.branchManager.userID]), id: scheduleId },
          { authData: w.branchManager },
        ),
      ),
    ).toBe("not_found");
    expect(await ownersSchedule()).toMatchObject({
      hour: 7,
      recipientUserIds: [w.owner.userID],
      createdBy: w.owner.userID,
    });
  });

  it("the owner's own update passes", async () => {
    const s = await reports.saveReportSchedule(
      { ...body(9, [w.owner.userID]), id: scheduleId },
      { authData: w.owner },
    );
    expect(s.id).toBe(scheduleId);
    expect(await ownersSchedule()).toMatchObject({ hour: 9, createdBy: w.owner.userID });
  });
});
