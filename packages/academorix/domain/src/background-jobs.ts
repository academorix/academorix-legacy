/*
 * Background jobs (owner review 2026-10-17 §6, rows 20.3 / 20.14): long work — sample data,
 * imports, exports, bulk sends — runs queued; the request returns at once. The member who
 * started it sees it in the notification centre's "Running" group with progress, then a
 * done / failed notification. notifications owns the records; these are the shared rules.
 */

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type BackgroundJobKind = "sample_data" | "import" | "export" | "bulk_send";
export const BACKGROUND_JOB_KINDS: readonly BackgroundJobKind[] = [
  "sample_data",
  "import",
  "export",
  "bulk_send",
];

export type BackgroundJobStatus = "running" | "done" | "failed";

export interface BackgroundJob {
  id: string;
  kind: BackgroundJobKind;
  /** What the member started, in their words ("Sample data (full)"). */
  label: string;
  status: BackgroundJobStatus;
  /** Steps finished so far; `total` null = indeterminate. */
  done: number;
  total: number | null;
  /** What it is doing now, a short key the console words ("athletes"); null when not reported. */
  step: string | null;
  /** Console path to open when it finishes, or null. */
  link: string | null;
  /**
   * The file an export made (platform/files), or null. Only the member who started the job can
   * download it: the console asks files for a freshly signed link when they click. Kept one day.
   */
  fileId: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

/**
 * What an import or export endpoint answers when the work was queued: the job to follow in the
 * notification centre's "Running" group.
 */
export interface QueuedJob {
  jobId: string;
}

/**
 * What an import commit answers beside its report: the job it ran as (null on a dry run, or when
 * the job couldn't be opened for a small file) and whether it was queued — then the created ids /
 * counts are empty and the job in the notification centre reports the rest.
 */
export interface ImportJobFields {
  jobId: string | null;
  queued: boolean;
}

/**
 * Imports with more valid rows than this run on a background worker; smaller ones finish inside
 * the request (still recorded as a job, so both read the same in the notification centre).
 */
export const JOB_INLINE_ROWS = 25;

/** Progress is reported every this many rows (and at the end), not on every row. */
export const JOB_PROGRESS_EVERY = 10;

/** An export file is kept this long after it was made, then removed for good. */
export const EXPORT_FILE_TTL_MS = 24 * 3_600_000;

/** Whether an import of `validRows` runs on the background worker rather than in the request. */
export function runsInBackground(validRows: number): boolean {
  return validRows > JOB_INLINE_ROWS;
}

/** "Stopped at line 14: <why>. 12 of 40 rows were imported." — a failed import's error summary. */
export function importFailureSummary(o: {
  line: number | null;
  reason: string;
  done: number;
  total: number;
}): string {
  const at = o.line === null ? "Stopped" : `Stopped at line ${o.line}`;
  const reason = o.reason.trim().replace(/[.\s]+$/, "");
  return `${at}: ${reason}. ${o.done} of ${o.total} rows were imported.`.slice(0, 300);
}

/** One row of an import that was not (fully) done, with a reason safe to show. */
export interface ImportRowProblem {
  line: number;
  reason: string;
}

/**
 * "38 of 40 rows were imported. Line 14: <why>. Line 20: <why>." — the error summary of a queued
 * import whose rows each stand alone: the rows that failed are named, the rest stay imported.
 * Capped at 300 characters; rows that don't fit are counted ("and 3 more rows").
 */
export function importRowsSummary(o: {
  done: number;
  total: number;
  problems: readonly ImportRowProblem[];
}): string {
  let out = `${o.done} of ${o.total} rows were imported.`;
  for (let i = 0; i < o.problems.length; i++) {
    const p = o.problems[i]!;
    const next = ` Line ${p.line}: ${p.reason.trim().replace(/[.\s]+$/, "")}.`;
    const left = o.problems.length - i;
    const more = ` and ${left} more ${left === 1 ? "row" : "rows"}.`;
    if (out.length + next.length > 300 - (left > 1 ? more.length : 0)) {
      out = out.replace(/\.$/, "") + more;
      break;
    }
    out += next;
  }
  return out.slice(0, 300);
}

export interface BackgroundJobPatch {
  done?: number;
  total?: number | null;
  step?: string | null;
  status?: BackgroundJobStatus;
  error?: string | null;
}

/** A job not heard from for this long is reported failed (its worker died mid-run). */
export const JOB_STALE_MS = 15 * 60_000;

export function isBackgroundJobKind(v: unknown): v is BackgroundJobKind {
  return (BACKGROUND_JOB_KINDS as readonly unknown[]).includes(v);
}

/**
 * Apply a progress / finish patch. A finished job is final (a late progress update or a
 * redelivered finish changes nothing); `done` never goes backwards or past `total`.
 * Returns `finished: true` only on the transition into done / failed (the moment to notify).
 */
export function applyJobPatch(
  job: Pick<BackgroundJob, "status" | "done" | "total" | "error"> & { step?: string | null },
  patch: BackgroundJobPatch,
): {
  status: BackgroundJobStatus;
  done: number;
  total: number | null;
  error: string | null;
  step: string | null;
  finished: boolean;
} {
  if (job.status !== "running") return { ...job, step: job.step ?? null, finished: false };
  const total = patch.total === undefined ? job.total : patch.total;
  const status = patch.status ?? "running";
  let done = Math.max(job.done, Math.floor(patch.done ?? job.done));
  if (status === "done" && total !== null) done = total;
  if (total !== null) done = Math.min(done, total);
  const error = status === "failed" ? (patch.error ?? job.error ?? "failed").slice(0, 300) : null;
  const step = patch.step === undefined ? (job.step ?? null) : (patch.step?.slice(0, 40) ?? null);
  return { status, done, total, error, step, finished: status !== "running" };
}

/** A running job whose last update is older than `JOB_STALE_MS` is shown (and treated) as failed. */
export function isStaleJob(
  job: { status: string; updatedAt: Date | string },
  now: Date = new Date(),
): boolean {
  return (
    job.status === "running" && now.getTime() - new Date(job.updatedAt).getTime() > JOB_STALE_MS
  );
}

/** 0–100 for a progress bar, or null when indeterminate. */
export function jobPercent(job: Pick<BackgroundJob, "done" | "total" | "status">): number | null {
  if (job.status === "done") return 100;
  if (job.total === null || job.total <= 0) return null;
  return Math.round((Math.min(job.done, job.total) / job.total) * 100);
}
