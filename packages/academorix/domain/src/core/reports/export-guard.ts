/**
 * @file export-guard.ts
 * @description Purpose: the pure rules of a report export that names people (ACA-3228, board
 * ReportView, canvas console-direction): which runs name a person, the reasons a member may give,
 * how a reason is checked and written, and the 10,000-row stop. Boundary: no I/O; the reports
 * service enforces these (`services/academorix/reports`, endpoints.action.ts) and the console only
 * presents them. Governing contract: Linear ACA-3228; flag `reports.exportGuard`.
 *
 * - A run names people when its rows are people: arrears (payers and their athletes), coach
 *   utilisation (coaches) and attendance grouped by athlete or coach. Totals by team, branch, sport,
 *   month, venue or funnel step name nobody and ask no reason.
 * - A reason is one of four kinds; "Something else" needs the member's own words. The words are kept
 *   on the export's audit record (`reason`), which owners and admins read in the export history.
 * - A report shows, and an export carries, at most `REPORT_ROW_LIMIT` rows; past it the member is
 *   told to narrow the filters (never a cut file that looks complete).
 * - On screen, rows that name people come `REPORT_VIEW_PAGE_SIZE` at a time, and the runs that
 *   return them are counted per member (`REPORT_VIEW_PAGE_RATE`) and audited (ACA-3966).
 */
import type { AttendanceDimension } from "./attendance";
import type { ReportKey } from "./catalog";

/** The platform flag behind the guard (`packages/academorix/api/src/core/flags.ts`). */
export const REPORT_EXPORT_GUARD_FLAG = "reports.exportGuard";

/** The most rows a report shows or an export carries. */
export const REPORT_ROW_LIMIT = 10_000;

/** Whether a run with `rows` table rows is past the stop. */
export const overReportRowLimit = (rows: number): boolean => rows > REPORT_ROW_LIMIT;

/**
 * The most person-naming rows one on-screen run answers (ACA-3966): a report whose rows name people
 * is shown a page at a time, so the view is never the export by another name. Totals that name
 * nobody come whole.
 */
export const REPORT_VIEW_PAGE_SIZE = 200;

/**
 * The on-screen runs that return person-naming rows a member may make (ACA-3966): at most `max` in
 * any `windowMinutes` (a sliding window, per member and academy). Past it the run refuses with
 * `rate_limited` and the seconds to wait.
 */
export const REPORT_VIEW_PAGE_RATE = { max: 40, windowMinutes: 10 } as const;

/** The attendance breakdowns whose rows are people. */
export const PERSON_DIMENSIONS: readonly AttendanceDimension[] = ["athlete", "coach"];

/**
 * Whether the rows of a run name a person (`groupBy` is attendance's breakdown; the run's default is
 * by team). The server asks this of the run it is about to export, never of a client's word.
 */
export function reportNamesPeople(key: ReportKey, groupBy?: string | null): boolean {
  switch (key) {
    case "arrears":
    case "coach_utilisation":
      return true;
    case "attendance":
      return PERSON_DIMENSIONS.some((d) => d === (groupBy ?? "team"));
    case "revenue":
    case "retention":
    case "venue_occupancy":
    case "enrollment_funnel":
      return false;
  }
}

/** Why a member needs a file that names people (written out: it reaches an Encore request). */
export type ReportExportReasonKind =
  | "family_letters"
  | "coach_planning"
  | "guardian_request"
  | "other";

/** The reason kinds in the order the dialog lists them, with the words the audit record keeps. */
export const REPORT_EXPORT_REASONS = [
  { id: "family_letters", label: "End of term letters to families" },
  { id: "coach_planning", label: "A coach's planning for their team" },
  { id: "guardian_request", label: "Asked for by an athlete's guardian" },
  { id: "other", label: "Something else" },
] as const satisfies readonly { id: ReportExportReasonKind; label: string }[];

/** A reason as a request carries it. */
export interface ReportExportReason {
  kind: ReportExportReasonKind;
  /** The member's own words: needed for "other", optional otherwise. */
  note?: string;
}

/** The longest note kept. */
export const REPORT_EXPORT_NOTE_MAX = 300;
/** The shortest "Something else" note that says anything. */
export const REPORT_EXPORT_NOTE_MIN = 4;

export type ReportExportReasonCheck =
  | { ok: true; kind: ReportExportReasonKind; text: string }
  | { ok: false; problem: "missing" | "unknown_kind" | "note_needed" | "note_too_long" };

const isReasonKind = (v: unknown): v is ReportExportReasonKind =>
  REPORT_EXPORT_REASONS.some((r) => r.id === v);

/**
 * Check a reason and give the words the audit record keeps: the kind's label, then the member's
 * note when there is one ("Asked for by an athlete's guardian: Sara's mother"); for "other", the
 * note alone. Whitespace runs collapse; control characters are dropped.
 */
export function checkReportExportReason(
  reason: { kind?: unknown; note?: unknown } | null | undefined,
): ReportExportReasonCheck {
  if (!reason || reason.kind === undefined || reason.kind === null)
    return { ok: false, problem: "missing" };
  if (!isReasonKind(reason.kind)) return { ok: false, problem: "unknown_kind" };
  const raw = typeof reason.note === "string" ? reason.note : "";
  const note = Array.from(raw, (c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (note.length > REPORT_EXPORT_NOTE_MAX) return { ok: false, problem: "note_too_long" };
  if (reason.kind === "other") {
    if (note.length < REPORT_EXPORT_NOTE_MIN) return { ok: false, problem: "note_needed" };
    return { ok: true, kind: "other", text: note };
  }
  const label = REPORT_EXPORT_REASONS.find((r) => r.id === reason.kind)!.label;
  return { ok: true, kind: reason.kind, text: note ? `${label}: ${note}` : label };
}

/**
 * What the platform flag store answered for `reports.exportGuard` (`config.platformCapabilityFlag`):
 * `source` is "store" when the stored flags were read (an absent row reads as the catalogue
 * default, guarded in every environment: ACA-4005), "defaults" when the store could not be read and
 * only the catalogue default came back.
 */
export interface ReportExportGuardRead {
  on: boolean;
  source: "store" | "defaults";
}

/**
 * Whether the export guard applies (reason, fresh passkey, the 10,000-row stop and CSV-free
 * schedules), given the flag read. It fails closed: only an OFF the flag store itself answered (a
 * stored global OFF, the one kill switch) turns the guard off. A store that could not be read
 * ("defaults") or a call that failed ("unreadable") applies the guard, whatever the default says.
 */
export function exportGuardFrom(read: ReportExportGuardRead | "unreadable"): boolean {
  if (read === "unreadable" || read.source !== "store") return true;
  return read.on;
}
