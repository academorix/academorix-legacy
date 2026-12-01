import { reportCsv, type ReportTable } from "@academorix/domain";

import type { SessionReportWire } from "../actions/reports.action";

/*
 * Spec 058 E.41, the downloadable part: the session report as RFC 4180 CSV, one file per part. Pure: it
 * only turns a report the caller may already read into text (`reportCsv` neutralises text that looks like
 * a formula). Money is integer MINOR units in a `…Minor` column next to a `currency` column: one report
 * can hold several currencies, which a single-currency money column cannot, and a spreadsheet keeps the
 * integers exact.
 *
 *   utilisation   one row per group and currency earned (a group with no earnings: one row, empty currency)
 *   rollforward   the unused-units liability per currency: units and value, opening to closing
 *   sessions      one row per funding (the reconciliation export by session; no names)
 */

export const REPORT_PARTS = ["utilisation", "rollforward", "sessions"] as const;
export type SessionReportPart = (typeof REPORT_PARTS)[number];

const text = (key: string, label: string) => ({ key, label, kind: "text" as const });
const num = (key: string, label: string) => ({ key, label, kind: "number" as const });

function tableOf(r: SessionReportWire, part: SessionReportPart): ReportTable {
  if (part === "utilisation")
    return {
      currency: null,
      columns: [
        text("group", r.by),
        text("label", "Label"),
        num("bookings", "Bookings"),
        num("attended", "Attended"),
        num("forfeited", "Forfeited"),
        num("released", "Released"),
        num("open", "Open"),
        num("unitsUsed", "Units used"),
        text("currency", "Currency"),
        num("earnedMinor", "Earned (minor units)"),
      ],
      rows: r.rows.flatMap((x) => {
        const head = [
          x.key,
          x.label,
          x.bookings,
          x.attended,
          x.forfeited,
          x.released,
          x.open,
          x.unitsUsed,
        ];
        return x.earned.length
          ? x.earned.map((e) => [...head, e.currency, e.amountMinor])
          : [[...head, null, 0]];
      }),
    };
  if (part === "rollforward")
    return {
      currency: null,
      columns: [
        text("currency", "Currency"),
        num("openingUnits", "Opening units"),
        num("grantedUnits", "Granted units"),
        num("usedUnits", "Used units"),
        num("forfeitedUnits", "Forfeited units"),
        num("expiredUnits", "Expired units"),
        num("otherUnits", "Other units"),
        num("closingUnits", "Closing units"),
        num("openingMinor", "Opening (minor units)"),
        num("grantedMinor", "Granted (minor units)"),
        num("usedMinor", "Used (minor units)"),
        num("forfeitedMinor", "Forfeited (minor units)"),
        num("expiredMinor", "Expired (minor units)"),
        num("otherMinor", "Other (minor units)"),
        num("closingMinor", "Closing (minor units)"),
      ],
      rows: r.rollForward.map((x) => [
        x.currency,
        x.openingUnits,
        x.grantedUnits,
        x.usedUnits,
        x.forfeitedUnits,
        x.expiredUnits,
        x.otherUnits,
        x.closingUnits,
        x.openingMinor,
        x.grantedMinor,
        x.usedMinor,
        x.forfeitedMinor,
        x.expiredMinor,
        x.otherMinor,
        x.closingMinor,
      ]),
    };
  return {
    currency: null,
    columns: [
      text("bookingId", "Booking"),
      text("sessionId", "Session"),
      text("startsAt", "Starts at"),
      text("programme", "Programme"),
      text("kind", "Kind"),
      text("source", "Source"),
      text("status", "Status"),
      num("units", "Units"),
      text("currency", "Currency"),
      num("amountMinor", "Amount (minor units)"),
      num("listMinor", "List price (minor units)"),
      num("siblingMinor", "Sibling discount (minor units)"),
      num("promotionMinor", "Promotion (minor units)"),
    ],
    rows: r.sessions.map((s) => [
      s.bookingId,
      s.sessionId,
      s.startsAt,
      s.programme,
      s.kind,
      s.source,
      s.status,
      s.units,
      s.currency,
      s.amountMinor,
      s.listMinor,
      s.siblingMinor,
      s.promotionMinor,
    ]),
  };
}

/** "session-report-utilisation-2026-09-01-to-2026-09-28.csv". */
export const sessionReportFilename = (
  r: Pick<SessionReportWire, "from" | "to">,
  part: SessionReportPart,
) => `session-report-${part}-${r.from}-to-${r.to}.csv`;

/** One part of the report as CSV, with its file name and row count. */
export function sessionReportCsv(
  r: SessionReportWire,
  part: SessionReportPart,
): { filename: string; csv: string; rows: number } {
  const table = tableOf(r, part);
  return {
    filename: sessionReportFilename(r, part),
    csv: reportCsv(table),
    rows: table.rows.length,
  };
}
