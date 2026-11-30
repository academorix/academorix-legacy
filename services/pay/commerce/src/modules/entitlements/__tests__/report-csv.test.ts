import { describe, expect, it } from "vitest";

import {
  REPORT_PARTS,
  sessionReportCsv,
  sessionReportFilename,
} from "../functions/report-csv.function";
import type { SessionReportWire } from "../actions/reports.action";

/* Spec 058 E.41: the session report as CSV (pure). */

const report: SessionReportWire = {
  from: "2026-09-01",
  to: "2026-09-28",
  by: "programme",
  truncated: false,
  rows: [
    {
      key: "elite.u10",
      label: "U10 Boys",
      bookings: 10,
      attended: 7,
      forfeited: 1,
      released: 2,
      open: 0,
      unitsUsed: 8,
      earned: [
        { currency: "AED", amountMinor: 12_000 },
        { currency: "USD", amountMinor: 500 },
      ],
    },
    {
      key: "=cmd|' /C calc'!A0",
      label: 'Holiday camp, "day 1"',
      bookings: 2,
      attended: 0,
      forfeited: 0,
      released: 0,
      open: 2,
      unitsUsed: 0,
      earned: [],
    },
  ],
  rollForward: [
    {
      currency: "AED",
      openingUnits: 10,
      grantedUnits: 20,
      usedUnits: 8,
      forfeitedUnits: 1,
      expiredUnits: 0,
      otherUnits: 0,
      closingUnits: 21,
      openingMinor: 1_000,
      grantedMinor: 2_000,
      usedMinor: 800,
      forfeitedMinor: 100,
      expiredMinor: 0,
      otherMinor: 0,
      closingMinor: 2_100,
    },
    {
      currency: null,
      openingUnits: 0,
      grantedUnits: 3,
      usedUnits: 0,
      forfeitedUnits: 0,
      expiredUnits: 0,
      otherUnits: 0,
      closingUnits: 3,
      openingMinor: 0,
      grantedMinor: 0,
      usedMinor: 0,
      forfeitedMinor: 0,
      expiredMinor: 0,
      otherMinor: 0,
      closingMinor: 0,
    },
  ],
  sessions: [
    {
      bookingId: "sbk_1",
      sessionId: "evt_1",
      startsAt: "2026-09-02T16:00:00.000Z",
      programme: "U10 Boys",
      kind: "training",
      source: "payg",
      status: "consumed",
      units: 1,
      amountMinor: 3_500,
      currency: "AED",
      listMinor: 4_000,
      siblingMinor: 500,
      promotionMinor: 0,
    },
    {
      bookingId: "sbk_2",
      sessionId: "evt_2",
      startsAt: null,
      programme: "",
      kind: "",
      source: "allowance",
      status: "held",
      units: 1,
      amountMinor: null,
      currency: null,
      listMinor: null,
      siblingMinor: 0,
      promotionMinor: 0,
    },
  ],
};

const lines = (csv: string) => csv.split("\r\n");

describe("sessionReportCsv", () => {
  it("names the file by part and window", () => {
    expect(sessionReportFilename(report, "sessions")).toBe(
      "session-report-sessions-2026-09-01-to-2026-09-28.csv",
    );
    expect(REPORT_PARTS).toEqual(["utilisation", "rollforward", "sessions"]);
  });

  it("utilisation: one row per group and currency; a group with no earnings keeps one row", () => {
    const out = sessionReportCsv(report, "utilisation");
    const l = lines(out.csv);
    expect(l[0]).toBe(
      "programme,Label,Bookings,Attended,Forfeited,Released,Open,Units used,Currency,Earned (minor units)",
    );
    expect(l[1]).toBe("elite.u10,U10 Boys,10,7,1,2,0,8,AED,12000");
    expect(l[2]).toBe("elite.u10,U10 Boys,10,7,1,2,0,8,USD,500");
    expect(out.rows).toBe(3);
    expect(l.at(-1)).toBe(""); // CRLF at the end
  });

  it("neutralises a cell that looks like a formula and quotes commas and quotes", () => {
    const l = lines(sessionReportCsv(report, "utilisation").csv);
    const row = l[3]!;
    expect(row.startsWith("=")).toBe(false); // the formula is defanged (a leading quote)
    expect(row).toContain('"Holiday camp, ""day 1"""');
    expect(row).toMatch(/,2,0,0,0,2,0,,0$/); // no currency, 0 earned
  });

  it("roll-forward: a priced currency and the null currency (no value), integers in minor units", () => {
    const out = sessionReportCsv(report, "rollforward");
    const l = lines(out.csv);
    expect(l[1]).toBe("AED,10,20,8,1,0,0,21,1000,2000,800,100,0,0,2100");
    expect(l[2]).toBe(",0,3,0,0,0,0,3,0,0,0,0,0,0,0");
    expect(out.rows).toBe(2);
  });

  it("sessions: one row per funding, a missing amount or date is an empty cell", () => {
    const out = sessionReportCsv(report, "sessions");
    const l = lines(out.csv);
    expect(l[1]).toBe(
      "sbk_1,evt_1,2026-09-02T16:00:00.000Z,U10 Boys,training,payg,consumed,1,AED,3500,4000,500,0",
    );
    expect(l[2]).toBe("sbk_2,evt_2,,,,allowance,held,1,,,,0,0");
    expect(out.rows).toBe(2);
  });

  it("an empty report is a header and no rows", () => {
    const empty = { ...report, rows: [], rollForward: [], sessions: [] };
    for (const part of REPORT_PARTS) {
      const out = sessionReportCsv(empty, part);
      expect(out.rows).toBe(0);
      expect(lines(out.csv)).toHaveLength(2);
    }
  });
});
