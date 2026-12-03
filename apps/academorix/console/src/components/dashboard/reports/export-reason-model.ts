/**
 * @file export-reason-model.ts
 * @description Purpose: the console's pure half of the report export guard (ACA-3228, board
 * ReportView): whether the export button asks "Why do you need it?" first, who the rows name, the
 * reason the dialog sends, and the row count of a "too much data" refusal. Boundary: presentation
 * only; the reports service decides (it refuses an export without a reason while the flag
 * `reports.exportGuard` is on, and a run past 10,000 rows), and the rules live in `@academorix/domain`
 * reports/export-guard.ts. Governing contract: Linear ACA-3228.
 */
import { stableErrorCode } from "@academorix/api";
import {
  checkReportExportReason,
  REPORT_EXPORT_REASONS,
  REPORT_ROW_LIMIT,
  reportNamesPeople,
  type ReportExportReason,
  type ReportExportReasonKind,
  type ReportKey,
} from "@academorix/domain";

/** Whether the export asks for a reason first: the guard is on and the rows name people. */
export function exportAsksReason(guardOn: boolean, key: ReportKey, groupBy?: string | null) {
  return guardOn && reportNamesPeople(key, groupBy);
}

/**
 * Whether a refusal says the server asks for a reason the console did not (ACA-4005): the export
 * guard is on at the server while this console read it off (a member config loaded before a
 * Platform Operator lifted the kill switch). The console then opens "Why do you need it?" instead
 * of showing the refusal, so an export never goes out unasked whatever the console read.
 */
export function serverAsksReason(e: unknown): boolean {
  return stableErrorCode(e) === "reports_export_reason_required";
}

/**
 * Whether a print must be recorded by the server before the window opens although the console
 * reads the guard off: the rows name people, so a guard the server holds on asks for a reason
 * (`serverAsksReason`) instead of letting an unrecorded print through. Totals print at once.
 */
export const printRecordedFirst = (key: ReportKey, groupBy?: string | null): boolean =>
  reportNamesPeople(key, groupBy);

/**
 * What the reason step guards: the report CSV (a background job, the file kept one day), a file the
 * browser downloads at once (the term review CSV), or the print window (Print / save as PDF).
 */
export type ExportOutput = "csv" | "download" | "print";

/**
 * Whether Print / save as PDF of a report asks for a reason first: the same rule as its CSV (the
 * guard is on and the rows name people). The server records the print before the window opens.
 */
export const printAsksReason = exportAsksReason;

/**
 * Whether the attendance analytics page (/attendance/analytics) prints its drop-out risk list, which
 * names each at-risk athlete with their team and reasons, for every grouping. While the guard is on
 * it never does: the list is kept out of Print / save as PDF and the browser's own print, so the
 * page's print names nobody and the server's record of it (`recordReportPrint`, judged by the rows
 * of its own run) is right to ask no reason for a grouping by team. Off: today's print.
 */
export const riskNamesInPrint = (guardOn: boolean): boolean => !guardOn;

/**
 * Whether a term review's CSV or PDF asks for a reason first: whenever the guard is on, since a
 * term review always names its athlete (the server's `guardNamedOutput`).
 */
export const termReviewAsksReason = (guardOn: boolean): boolean => guardOn;

/** Who the rows of a people-naming run are, for the dialog's words. */
export type NamedPeople = "athlete" | "coach" | "payer";

export function namedPeople(key: ReportKey, groupBy?: string | null): NamedPeople {
  if (key === "arrears") return "payer";
  if (key === "coach_utilisation") return "coach";
  return groupBy === "coach" ? "coach" : "athlete";
}

/** What the dialog says is wrong before it sends anything (null: it can send). */
export type ReasonProblem = "choose" | "words" | "too_long";

/**
 * The reason the dialog sends for the chosen kind and the words typed (only "other" sends words),
 * or what to fix first. The same rule as the server's, so the member sees it before the request.
 */
export function reasonToSend(
  kind: ReportExportReasonKind | null,
  note: string,
): { ok: true; reason: ReportExportReason } | { ok: false; problem: ReasonProblem } {
  if (!kind) return { ok: false, problem: "choose" };
  const reason: ReportExportReason = kind === "other" ? { kind, note } : { kind };
  const c = checkReportExportReason(reason);
  if (c.ok) return { ok: true, reason: kind === "other" ? { kind, note: c.text } : { kind } };
  return { ok: false, problem: c.problem === "note_too_long" ? "too_long" : "words" };
}

const numberIn = (x: unknown, field: string): number | null => {
  if (!x || typeof x !== "object" || !(field in x)) return null;
  const v: unknown = Reflect.get(x, field);
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/**
 * The "too much data" refusal of a run or export (`reports_too_many_rows`): the rows it would have
 * been, when the server said, and the limit. Null for any other error.
 */
export function tooManyRowsOf(e: unknown): { rows: number | null; limit: number } | null {
  if (stableErrorCode(e) !== "reports_too_many_rows") return null;
  const extra = e && typeof e === "object" && "extra" in e ? e.extra : null;
  return { rows: numberIn(extra, "rows"), limit: numberIn(extra, "limit") ?? REPORT_ROW_LIMIT };
}

/** What the export history shows of one `report.exported` record: rows, and why (null: totals). */
export interface ExportHistoryFacts {
  rows: number | null;
  /**
   * A listed reason's kind, shown in the reader's language, when the record keeps its words alone;
   * null for "other", for a listed reason with the member's own words added, or for none.
   */
  reasonKind: Exclude<ReportExportReasonKind, "other"> | null;
  /** The record's words (the member's own for "other"); null when no reason was asked. */
  reasonText: string | null;
}

export function exportHistoryFacts(e: {
  changes: readonly { field: string; after?: unknown; masked?: boolean }[];
  reason: string | null;
}): ExportHistoryFacts {
  const after = (field: string) => {
    const c = e.changes.find((x) => x.field === field && !x.masked);
    return c ? c.after : undefined;
  };
  const rows = after("rows");
  const kind = after("reasonKind");
  const listed = REPORT_EXPORT_REASONS.find(
    (r) => r.id === kind && r.id !== "other" && r.label === e.reason,
  );
  return {
    rows: typeof rows === "number" ? rows : null,
    reasonKind: listed && listed.id !== "other" ? listed.id : null,
    reasonText: e.reason,
  };
}
