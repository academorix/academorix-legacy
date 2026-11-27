/*
 * What an export says, as pure functions (no React, no package runtime: types only, so the node test
 * runs this file as it is). `components/export-menu.tsx` and `components/export-status.tsx` read the
 * state of `useExportJob()` and ask this file what to say and what to offer.
 *
 *   line     -> the one word of where the export stands: requesting, queued, running, ready, failed,
 *               suppressed (the server refused to write a file that held a small count), cancelled, expired
 *   reason   -> the sentence of the catalogue (`oversight.export.reason.<key>`)
 *   action   -> the one button the status leads with: Cancel while it is made, Download when it is ready,
 *               Try again after a failure, Make it again when the file is gone
 *   cut      -> what suppression did to a ready file ("Fewer than 6" cells), so the person is told
 *
 * The file is made by the server from the rows the screen shows, after the same cut to the official's
 * reach and the same suppression: nothing here builds a file.
 */

export type ExportPhaseName =
  | "idle"
  | "requesting"
  | "waiting"
  | "ready"
  | "failed"
  | "cancelled"
  | "expired";

export interface JobLike {
  state: "queued" | "running" | "ready" | "failed" | "cancelled" | "expired";
  reason?: string;
  suppression: { underFloor: number; hidden: number } | null;
  file?: { name: string; size: number; rows: number };
  expiresAt?: string;
}

export interface ExportView {
  phase: ExportPhaseName;
  job: JobLike | null;
  reason: string | null;
}

export type ExportLine =
  | "idle"
  | "requesting"
  | "queued"
  | "running"
  | "ready"
  | "failed"
  | "suppressed"
  | "cancelled"
  | "expired";

/** The server refuses to write a file that holds a named child or a small count that was not cut. */
export const SUPPRESSION_REASON = "suppression_violation";

export function exportLine(view: ExportView): ExportLine {
  switch (view.phase) {
    case "idle":
      return "idle";
    case "requesting":
      return "requesting";
    case "waiting":
      return view.job?.state === "running" ? "running" : "queued";
    case "ready":
      return "ready";
    case "cancelled":
      return "cancelled";
    case "expired":
      return "expired";
    case "failed":
      return view.reason === SUPPRESSION_REASON ? "suppressed" : "failed";
  }
}

/** Something is on its way: the status shows a bar with no value and offers Cancel. */
export const isMaking = (line: ExportLine): boolean =>
  line === "requesting" || line === "queued" || line === "running";

/* ------------------------------------------------------------------------------- the reasons */

/** The reasons an export can end in, as the keys under `oversight.export.reason.`. Anything else is `unknown`. */
export const EXPORT_REASON_KEYS = [
  "too_many_rows",
  "unsupported_format",
  "storage_unavailable",
  "suppression_violation",
  "poll_timeout",
  "too_many_exports",
  "permission_denied",
  "unauthenticated",
  "unavailable",
  "not_found",
] as const;
export type ExportReasonKey = (typeof EXPORT_REASON_KEYS)[number] | "unknown";

export function exportReasonKey(reason: string | null | undefined): ExportReasonKey {
  return (EXPORT_REASON_KEYS as readonly string[]).includes(reason ?? "")
    ? (reason as ExportReasonKey)
    : "unknown";
}

/** A failure that asking again can mend (the store, the wait, the network); the others need another request. */
export function isRetryableReason(reason: string | null | undefined): boolean {
  const key = exportReasonKey(reason);
  return (
    key === "storage_unavailable" ||
    key === "poll_timeout" ||
    key === "unavailable" ||
    key === "too_many_exports" ||
    key === "unknown"
  );
}

/* -------------------------------------------------------------------------------- the actions */

export type ExportAction = "cancel" | "download" | "retry" | "remake" | "none";

/** The one action the status leads with. */
export function exportAction(line: ExportLine, reason: string | null): ExportAction {
  switch (line) {
    case "requesting":
    case "queued":
    case "running":
      return "cancel";
    case "ready":
      return "download";
    case "failed":
      return isRetryableReason(reason) ? "retry" : "none";
    case "cancelled":
    case "expired":
      return "remake";
    default:
      return "none";
  }
}

/* ----------------------------------------------------------------------------- what was cut */

/**
 * What suppression did to a ready file: how many cells were under the floor, and how many were hidden
 * with them so the cut ones cannot be worked out. `null` when the file holds no figure about children
 * or nothing needed cutting.
 */
export function cutOf(job: JobLike | null): { underFloor: number; hidden: number } | null {
  const cut = job?.suppression;
  if (!cut) return null;
  return cut.underFloor > 0 || cut.hidden > 0 ? cut : null;
}

/** Whole minutes left of a ready file's day, or `null` when it has no end. Never negative. */
export function minutesLeft(expiresAt: string | undefined, now: number): number | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 60_000));
}

/** Whether the file's day is over by the clock (the server's `expired` state may not be known yet). */
export const fileHasExpired = (expiresAt: string | undefined, now: number): boolean => {
  const left = minutesLeft(expiresAt, now);
  return left !== null && left === 0 && Date.parse(expiresAt as string) <= now;
};

/* ------------------------------------------------------------------------------- the file name */

/**
 * A name for the saved file when the server's is not known yet: the surface and the day, ASCII, no path.
 * The server's own name (`export.file.name`) is used whenever there is one.
 */
export function fallbackFileName(surface: string, format: string, day: string): string {
  const base = surface.replace(/^export_/, "").replace(/[^A-Za-z0-9_-]+/g, "-");
  return `${base || "export"}-${day.replaceAll("-", "")}.${format.replace(/[^a-z]/g, "") || "csv"}`;
}
