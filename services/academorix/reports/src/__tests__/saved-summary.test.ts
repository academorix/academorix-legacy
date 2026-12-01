import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, reports } from "~encore/clients";

import { gateTestOperator, idem, outcomeOf } from "../../../../platform/service-kit/testing";
import {
  LAYOUT_OVERVIEW_FLAG,
  LAYOUT_OVERVIEW_OFF_CODE,
} from "../modules/digests/actions/saved-summary";
import { reportsWorld, type ReportsWorld } from "./test-world";

/*
 * G5 (ACA-1249): the reports half of the layout overview counts the saved reports an academy shares
 * with every member, for that academy only; it is closed while its flag is off and to anyone
 * without `settings.tenant.edit`, and it answers a count, never a name or a filter.
 */

let A: ReportsWorld;
let B: ReportsWorld;

async function setFlag(world: ReportsWorld, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: world.tenantId,
      key: LAYOUT_OVERVIEW_FLAG,
      value,
      reason: "reports layout overview test",
    },
    { authData: gateTestOperator },
  );
}

const save = (world: ReportsWorld, name: string, key: string, shared: boolean) =>
  reports.saveReport(
    { idempotencyKey: idem(), name, key, filters: { period: "4w" }, shared },
    { authData: world.owner },
  );

beforeAll(async () => {
  A = await reportsWorld("rss-a");
  B = await reportsWorld("rss-b");
  await setFlag(A, true);
  await setFlag(B, true);
  await save(A, "Shared attendance", "attendance", true);
  await save(A, "Shared revenue", "revenue", true);
  await save(A, "My own attendance", "attendance", false);
});

afterAll(async () => {
  await setFlag(A, null);
  await setFlag(B, null);
});

describe("savedReportSummary", () => {
  it("counts the academy's shared saved reports, never a private one", async () => {
    expect(await reports.savedReportSummary({ authData: A.owner })).toEqual({ shared: 2 });
  });

  it("answers a count only: no report name or filter", async () => {
    const text = JSON.stringify(await reports.savedReportSummary({ authData: A.owner }));
    expect(text).not.toContain("Shared attendance");
    expect(text).not.toContain("4w");
  });

  it("never counts another academy's reports (tenant comes from the session)", async () => {
    expect(await reports.savedReportSummary({ authData: B.owner })).toEqual({ shared: 0 });
    await save(B, "B shared", "attendance", true);
    expect(await reports.savedReportSummary({ authData: B.owner })).toEqual({ shared: 1 });
    expect(await reports.savedReportSummary({ authData: A.owner })).toEqual({ shared: 2 });
  });

  it("refuses roles without settings.tenant.edit on the academy", async () => {
    expect(await outcomeOf(reports.savedReportSummary({ authData: A.branchManager }))).toBe(
      "missing_permission",
    );
    expect(await outcomeOf(reports.savedReportSummary({ authData: A.finance }))).toBe(
      "missing_permission",
    );
    expect(await outcomeOf(reports.savedReportSummary({ authData: A.coach }))).not.toBe("ok");
    expect(await outcomeOf(reports.savedReportSummary({ authData: A.guardian }))).not.toBe("ok");
  });

  it("refuses everyone, the owner included, while the flag is off", async () => {
    await setFlag(A, false);
    try {
      expect(await outcomeOf(reports.savedReportSummary({ authData: A.owner }))).toBe(
        LAYOUT_OVERVIEW_OFF_CODE,
      );
    } finally {
      await setFlag(A, true);
    }
  });

  it("is off by default: an academy with no override is refused", async () => {
    await setFlag(B, null);
    try {
      expect(await outcomeOf(reports.savedReportSummary({ authData: B.owner }))).toBe(
        LAYOUT_OVERVIEW_OFF_CODE,
      );
    } finally {
      await setFlag(B, true);
    }
  });
});
