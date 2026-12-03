import { REPORT_ROW_LIMIT, REPORT_VIEW_PAGE_SIZE } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { cursorOffset, runNamesPeople, viewPage } from "../functions/view-paging.function";
import type {
  AttendanceAnalyticsWire,
  ReportDataWire,
  ReportRunWire,
} from "../functions/wire.function";

/*
 * ACA-3966: POST /reports/run answered up to 10,000 person-naming rows to `reports.view`, the
 * guarded export by another name. Rows that name people now come at most 200 a page, with the
 * person lists in `data` cut to the same page. Pure: the endpoint's audit and per-member count are
 * in reports.test.ts (Encore).
 */

const summary = {
  sessions: 1,
  marks: 1,
  present: 1,
  late: 0,
  absent: 0,
  excused: 0,
  rate: 1,
  lateRate: 0,
  noShows: 0,
  noShowRate: 0,
  rsvpConfirmed: 0,
  rsvpKept: 0,
  rsvpAccuracy: null,
  walkIns: 0,
};

function runOf(data: ReportDataWire, rows: (string | number | null)[][]): ReportRunWire {
  return {
    key: data.key,
    title: "Report",
    filters: { period: "12w" },
    range: { from: "2026-09-01", to: "2026-11-30" },
    generatedAt: "2026-12-01T00:00:00.000Z",
    scopeLabel: "All branches",
    highlights: [{ label: "Total", value: String(rows.length) }],
    table: { columns: [{ key: "name", label: "Name", kind: "text" }], rows, currency: null },
    data,
  };
}

const names = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p} ${i}`);

function attendance(n: number, groupBy: string, risk = 0): ReportRunWire {
  const groups = names(n, "Row").map((label, i) => ({ key: `k${i}`, label, summary }));
  const table = {
    columns: [{ key: "name", label: "Name", kind: "text" }],
    rows: groups.map((g) => [g.label]),
    currency: null,
  };
  const at: AttendanceAnalyticsWire = {
    range: { from: "2026-09-01", to: "2026-11-30" },
    summary,
    previous: summary,
    trend: [],
    groupBy,
    groups,
    risk: names(risk, "Athlete").map((name, i) => ({
      athlete: { id: `ath_${i}`, name },
      team: null,
      level: "high",
      score: 100 - (i % 100),
      reasons: [],
      recentRate: null,
      priorRate: null,
      lastAttendedAt: null,
    })),
    table,
  };
  return { ...runOf({ key: "attendance", attendance: at }, table.rows), table };
}

function arrears(n: number): ReportRunWire {
  const payers = names(n, "Payer").map((payerName, i) => ({
    payerUserId: `usr_${i}`,
    payerName,
    athleteNames: [`Athlete ${i}`],
    invoices: 1,
    oldestDaysOverdue: 40,
    bucket: "31_60",
    amountDue: { amountMinor: 1000, currency: "AED" },
  }));
  const lines = payers.map((p, i) => ({
    invoiceId: `inv_${i}`,
    number: `INV-${i}`,
    payerUserId: p.payerUserId,
    athleteId: `ath_${i}`,
    dueOn: "2026-10-01",
    daysOverdue: 40,
    bucket: "31_60",
    amountDueMinor: 1000,
  }));
  return runOf(
    {
      key: "arrears",
      payers,
      ageing: {
        currency: "AED",
        asOf: "2026-12-01",
        buckets: [{ id: "31_60", label: "31 to 60 days", amountMinor: n * 1000, count: n }],
        totalMinor: n * 1000,
        notYetDueMinor: 0,
        lines,
      },
    },
    payers.map((p) => [p.payerName]),
  );
}

function coaches(n: number): ReportRunWire {
  const rows = names(n, "Coach").map((name, i) => ({
    coachId: `stf_${i}`,
    name,
    title: "Coach",
    delivered: 1,
    cancelled: 0,
    scheduled: 0,
    deliveredMinutes: 60,
    capacity: 1,
    utilisation: 1,
  }));
  return runOf(
    { key: "coach_utilisation", weeks: 12, rows },
    rows.map((r) => [r.name]),
  );
}

function revenue(months: number): ReportRunWire {
  const ms = names(months, "2026-").map((month) => ({
    month,
    invoicedMinor: 1,
    collectedMinor: 1,
  }));
  return runOf(
    {
      key: "revenue",
      months: ms,
      invoiced: { amountMinor: months, currency: "AED" },
      collected: { amountMinor: months, currency: "AED" },
      collectionRate: 1,
      pnlHref: "/finance/pnl",
    },
    ms.map((m) => [m.month]),
  );
}

describe("ACA-3966: the page size is capped", () => {
  it("is 200 rows", () => {
    expect(REPORT_VIEW_PAGE_SIZE).toBe(200);
  });

  it("a run of 1,234 payers answers 200 rows, and the page says where it sits", () => {
    const v = viewPage(arrears(1234), 0);
    expect(v.paged).toBe(true);
    expect(v.run.table.rows).toHaveLength(200);
    expect(v.personRows).toBe(200);
    expect(v.run.page).toEqual({
      offset: 0,
      size: 200,
      total: 1234,
      nextCursor: "200",
      previousCursor: null,
    });
  });

  it("the person lists in data are cut to the same page (payers, their invoice lines)", () => {
    const v = viewPage(arrears(1234), 400);
    if (v.run.data.key !== "arrears") throw new Error("wrong report");
    expect(v.run.data.payers).toHaveLength(200);
    expect(v.run.data.payers[0]!.payerName).toBe("Payer 400");
    expect(v.run.table.rows[0]).toEqual(["Payer 400"]);
    expect(v.run.data.ageing.lines).toHaveLength(200);
    expect(v.run.data.ageing.lines.every((l) => Number(l.payerUserId.slice(4)) >= 400)).toBe(true);
    // the ageing totals stay whole: they name nobody
    expect(v.run.data.ageing.totalMinor).toBe(1234 * 1000);
    expect(v.run.page).toMatchObject({ offset: 400, nextCursor: "600", previousCursor: "200" });
  });

  it("the last page holds the rest and has no next cursor", () => {
    const v = viewPage(coaches(450), 400);
    if (v.run.data.key !== "coach_utilisation") throw new Error("wrong report");
    expect(v.run.data.rows).toHaveLength(50);
    expect(v.run.table.rows).toHaveLength(50);
    expect(v.run.page).toMatchObject({ total: 450, nextCursor: null, previousCursor: "200" });
  });

  it("an offset past the end answers an empty page, never rows from elsewhere", () => {
    const v = viewPage(coaches(10), 5000);
    expect(v.run.table.rows).toHaveLength(0);
    expect(v.personRows).toBe(0);
    expect(v.run.page).toMatchObject({ offset: 10, total: 10, nextCursor: null });
  });

  it("attendance by athlete or coach is paged; its groups and table move together", () => {
    for (const groupBy of ["athlete", "coach"]) {
      const v = viewPage(attendance(500, groupBy), 200);
      if (v.run.data.key !== "attendance") throw new Error("wrong report");
      expect(v.paged).toBe(true);
      expect(v.run.data.attendance.groups).toHaveLength(200);
      expect(v.run.data.attendance.table.rows).toHaveLength(200);
      expect(v.run.data.attendance.groups[0]!.label).toBe("Row 200");
      expect(v.run.table.rows[0]).toEqual(["Row 200"]);
    }
  });

  it("the drop-out risk list (it names athletes in every breakdown) is cut to 200", () => {
    const v = viewPage(attendance(3, "team", 450), 0);
    if (v.run.data.key !== "attendance") throw new Error("wrong report");
    expect(v.paged).toBe(false);
    expect(v.run.data.attendance.risk).toHaveLength(200);
    expect(v.riskRows).toBe(200);
    expect(v.personRows).toBe(0);
  });

  it("totals that name nobody come whole, with no page", () => {
    const v = viewPage(revenue(12), 0);
    expect(v.paged).toBe(false);
    expect(v.names).toBe(false);
    expect(v.run.page).toBeUndefined();
    expect(v.run.table.rows).toHaveLength(12);
    const team = viewPage(attendance(300, "team"), 0);
    expect(team.run.table.rows).toHaveLength(300);
    expect(team.run.page).toBeUndefined();
  });

  it("the breakdown is read from the server's own run, never the request", () => {
    expect(runNamesPeople(attendance(1, "athlete"))).toBe(true);
    expect(runNamesPeople(attendance(1, "team"))).toBe(false);
    expect(runNamesPeople(arrears(1))).toBe(true);
    expect(runNamesPeople(coaches(1))).toBe(true);
    expect(runNamesPeople(revenue(1))).toBe(false);
  });

  it("paging off (a stored OFF of reports.exportGuard) answers the whole table, still counted", () => {
    const v = viewPage(arrears(450), 200, false);
    expect(v.paged).toBe(false);
    expect(v.names).toBe(true);
    expect(v.run.page).toBeUndefined();
    expect(v.run.table.rows).toHaveLength(450);
    expect(v.personRows).toBe(450);
  });

  it("headline figures stay as the engine worked them out over the whole run", () => {
    const v = viewPage(arrears(1234), 0);
    expect(v.run.highlights).toEqual([{ label: "Total", value: "1234" }]);
  });
});

describe("ACA-3966: cursors", () => {
  it("no cursor is the first page; a cursor is the row a page starts at", () => {
    expect(cursorOffset(undefined)).toBe(0);
    expect(cursorOffset("")).toBe(0);
    expect(cursorOffset("200")).toBe(200);
  });

  it("anything else is refused (null), never read as some other page", () => {
    for (const bad of ["-1", "1e3", "abc", "200.5", " 200", "0x10", "9999999"])
      expect(cursorOffset(bad)).toBeNull();
    expect(cursorOffset(String(REPORT_ROW_LIMIT + 1))).toBeNull();
    expect(cursorOffset(String(REPORT_ROW_LIMIT))).toBe(REPORT_ROW_LIMIT);
  });
});
