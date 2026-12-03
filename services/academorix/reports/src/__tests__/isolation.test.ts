import { beforeAll, describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { idem } from "#lib/testing";
import { RptInvoiceRow, RptMarkRow, SavedReportRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { code, reportsWorld, type ReportsWorld } from "./test-world";

let A: ReportsWorld;
let B: ReportsWorld;
let savedA: string;

beforeAll(async () => {
  A = await reportsWorld("isoa");
  B = await reportsWorld("isob");
  savedA = (
    await reports.saveReport(
      {
        idempotencyKey: idem(),
        name: "A only",
        key: "attendance",
        filters: { period: "4w" },
        shared: true,
      },
      { authData: A.owner },
    )
  ).id;
});

describe("reports isolation", () => {
  it("list: tenant B's reports hold none of A's facts", async () => {
    const a = await reports.attendanceAnalytics(
      { period: "12w", groupBy: "athlete" },
      { authData: B.owner },
    );
    const aIds = new Set([...A.u10.athletes, ...A.u12.athletes, ...A.marina.athletes]);
    expect(a.groups.some((g) => aIds.has(g.key))).toBe(false);
    expect(a.summary.sessions).toBe(24); // B's own sessions only
    expect(
      (await reports.savedReports({ authData: B.owner })).reports.map((r) => r.id),
    ).not.toContain(savedA);
  });

  it("get / update / delete: B on A's records is not_found", async () => {
    expect(
      await code(
        reports.athleteAttendance(
          { athleteId: A.u10.athletes[0]!, period: "12w" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        reports.saveReport(
          {
            idempotencyKey: idem(),
            id: savedA,
            name: "x",
            key: "attendance",
            filters: { period: "4w" },
            shared: true,
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        reports.removeSavedReport({ idempotencyKey: idem(), id: savedA }, { authData: B.owner }),
      ),
    ).toBe("not_found");
  });

  it("digest preview (ACA-3963): B previewing A's schedule is not_found", async () => {
    const s = await reports.saveReportSchedule(
      {
        idempotencyKey: idem(),
        savedReportId: savedA,
        cadence: "weekly",
        weekday: 1,
        dayOfMonth: 1,
        hour: 7,
        recipientUserIds: [A.owner.userID],
        attachCsv: true,
        active: true,
      },
      { authData: A.owner },
    );
    expect(
      await code(
        reports.previewReportDigest(
          { scheduleId: s.id, recipientUserId: A.owner.userID },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(reports.previewReportDigest({ scheduleId: s.id }, { authData: B.owner })),
    ).toBe("not_found");
    // A's own owner still previews it (the miss above is isolation, not a broken preview).
    expect(
      (await reports.previewReportDigest({ scheduleId: s.id }, { authData: A.owner })).scheduleId,
    ).toBe(s.id);
  });

  it("term review (row 2.33): B lists none of A's athletes and opens / exports none", async () => {
    const aIds = new Set([...A.u10.athletes, ...A.u12.athletes, ...A.marina.athletes]);
    const listed = (await reports.termReviewAthletes({ authData: B.owner })).athletes;
    expect(listed.some((x) => aIds.has(x.id))).toBe(false);
    const athleteId = A.u10.athletes[0]!;
    expect(
      await code(reports.termReview({ athleteId, period: "12w" }, { authData: B.owner })),
    ).toBe("not_found");
    // ACA-3228: the export asks why and for a fresh passkey first (flag on under `encore test`),
    // so B's owner gives both and still finds nothing of A's.
    const freshB = {
      ...B.owner,
      secondFactor: "passkey" as const,
      secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
    };
    expect(
      await code(
        reports.exportTermReview(
          {
            idempotencyKey: idem(),
            athleteId,
            period: "12w",
            format: "csv",
            reason: { kind: "family_letters" },
          },
          { authData: freshB },
        ),
      ),
    ).toBe("not_found");
    // A's own owner still opens it (the miss above is isolation, not a broken review).
    expect(
      (await reports.termReview({ athleteId, period: "12w" }, { authData: A.owner })).athlete.id,
    ).toBe(athleteId);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    for (const t of [
      "rpt_teams",
      "rpt_marks",
      "rpt_invoices",
      "rpt_people",
      "saved_reports",
      "report_schedules",
    ])
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(RptMarkRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(RptInvoiceRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(SavedReportRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
