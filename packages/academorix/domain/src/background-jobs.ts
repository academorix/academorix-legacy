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
  /**
   * How many times it was started: 1, then one more for each resume after its worker stopped
   * (it carries on from its last checkpoint) and each retry the member asked for (V2).
   */
  attempts: number;
  /**
   * Whether "Try again" can run it again from its last checkpoint: a failed queued job whose input
   * is still kept (one day) and that has attempts left. The server decides; the console only shows.
   */
  retryable: boolean;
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
  /** Rows not done beyond those listed (a resumed import keeps the first few reasons only). */
  more?: number;
}): string {
  const extra = o.more ?? 0;
  const moreRows = (left: number) => ` and ${left} more ${left === 1 ? "row" : "rows"}.`;
  let out = `${o.done} of ${o.total} rows were imported.`;
  for (let i = 0; i < o.problems.length; i++) {
    const p = o.problems[i]!;
    const next = ` Line ${p.line}: ${p.reason.trim().replace(/[.\s]+$/, "")}.`;
    const left = o.problems.length - i + extra;
    const more = moreRows(left);
    if (out.length + next.length > 300 - (left > 1 ? more.length : 0)) {
      return (out.replace(/\.$/, "") + more).slice(0, 300);
    }
    out += next;
  }
  if (extra > 0) out = out.replace(/\.$/, "") + moreRows(extra);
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

/*
 * V2 / V3: resume, duplicate refusal and exclusive locks (services/platform/service-kit/queued-jobs.ts).
 *
 * A queued job's worker sends a heartbeat every `JOB_HEARTBEAT_MS` while it works (progress counts
 * too). The notifications sweeper resumes a queued job silent for `JOB_RESUME_AFTER_MS`: it bumps
 * the job's attempt and hands it back to its service's worker, which carries on from the last
 * checkpoint the earlier attempt saved. After `JOB_MAX_ATTEMPTS` starts it fails the job instead.
 * A job that ran inside a request (no worker can pick it up) is failed after `JOB_STALE_MS`.
 */

/** How often a queued job's worker says it is still alive. */
export const JOB_HEARTBEAT_MS = 60_000;

/** A queued job silent this long is resumed from its checkpoint (three missed heartbeats). */
export const JOB_RESUME_AFTER_MS = 3 * 60_000;

/** Starts a job may have in all (the first run, resumes and retries). */
export const JOB_MAX_ATTEMPTS = 5;

/** A failed queued job can be retried while its input is still kept (the producer's cache). */
export const JOB_RETRY_WINDOW_MS = 24 * 3_600_000;

/**
 * What the sweeper does with a job that is still `running`: `resume` it on its service's worker,
 * `fail` it (it can't be resumed, or it ran out of attempts), or leave it (`null`: heard from
 * recently enough).
 */
export function sweepAction(
  job: { status: string; updatedAt: Date | string; resumable: boolean; attempts: number },
  now: Date = new Date(),
): "resume" | "fail" | null {
  if (job.status !== "running") return null;
  const silent = now.getTime() - new Date(job.updatedAt).getTime();
  if (job.resumable) {
    if (silent <= JOB_RESUME_AFTER_MS) return null;
    return job.attempts < JOB_MAX_ATTEMPTS ? "resume" : "fail";
  }
  return silent > JOB_STALE_MS ? "fail" : null;
}

/** Whether a failed job may be run again from its checkpoint (`retryable` on the wire). */
export function isRetryableJob(
  job: {
    status: string;
    resumable: boolean;
    attempts: number;
    finishedAt: Date | string | null;
  },
  now: Date = new Date(),
): boolean {
  return (
    job.status === "failed" &&
    job.resumable &&
    job.attempts < JOB_MAX_ATTEMPTS &&
    job.finishedAt !== null &&
    now.getTime() - new Date(job.finishedAt).getTime() < JOB_RETRY_WINDOW_MS
  );
}

/**
 * Why a new job was refused while another runs (V3): the same file / filters are already being
 * worked on (`duplicate`), or a job of the same kind holds the scope's lock (`locked`). `jobId`
 * is the running job; `own` says whether it is the caller's (only then can they open it).
 */
export interface JobConflict {
  reason: "duplicate" | "locked";
  jobId: string;
  own: boolean;
}

/** The detail field that carries the running job's id on a refusal (beside the stable code). */
export const JOB_CONFLICT_FIELD = "jobId";

/**
 * A per-row import's checkpoint (V2): every row up to `line` is finished (imported, or reported in
 * `problems`); `done` counts the rows imported so far; `total` is the first attempt's row count.
 * `inFlight` is the row that was being written when the checkpoint was saved: on a resume, if it
 * now reads as a duplicate, the earlier attempt finished it.
 */
export interface RowCheckpoint {
  total: number;
  line: number;
  done: number;
  /** Rows not imported at all (a problem row that was still written counts in `done`). */
  failed: number;
  /** The first `ROW_PROBLEMS_KEPT` rows not done, with why; the rest are counted in `more`. */
  problems: ImportRowProblem[];
  more: number;
  inFlight: number | null;
}

/** Row problems a checkpoint keeps word for word (the summary shows a few; the rest are counted). */
export const ROW_PROBLEMS_KEPT = 30;

/** A checkpoint read back from storage, or null when it isn't a row checkpoint. */
export function parseRowCheckpoint(v: unknown): RowCheckpoint | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Partial<RowCheckpoint>;
  const int = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0;
  if (!int(c.total) || !int(c.line) || !int(c.done) || !int(c.failed) || !Array.isArray(c.problems))
    return null;
  const problems = c.problems
    .filter(
      (p): p is ImportRowProblem =>
        !!p &&
        int((p as ImportRowProblem).line) &&
        typeof (p as ImportRowProblem).reason === "string",
    )
    .map((p) => ({ line: p.line, reason: p.reason.slice(0, 300) }));
  return {
    total: c.total!,
    line: c.line!,
    done: c.done!,
    failed: c.failed!,
    problems: problems.slice(0, ROW_PROBLEMS_KEPT),
    more: (int(c.more) ? c.more! : 0) + Math.max(0, problems.length - ROW_PROBLEMS_KEPT),
    inFlight: int(c.inFlight) ? c.inFlight! : null,
  };
}

/**
 * The bookkeeping of a per-row import that can be resumed (V2). The import's loop asks
 * `finishedEarlier` before each row (skip it when an earlier attempt finished it), calls `begin`
 * before writing it and `imported` / `problem` after; each returns the checkpoint to save. A
 * fresh run (no checkpoint) behaves exactly like the loop without it.
 *
 *   for (const r of report.rows) {
 *     if (run.finishedEarlier(r.line, r.row !== null)) continue;
 *     if (!r.row) continue;
 *     await save(run.begin(r.line));
 *     …write the row…
 *     await save(run.imported(r.line));         // or run.problem(r.line, reason, imported)
 *   }
 */
export class RowRun {
  readonly total: number;
  done: number;
  failed: number;
  readonly problems: ImportRowProblem[];
  more: number;
  private line: number;
  private inFlight: number | null;
  private readonly resumedAt: number;
  private readonly resumedInFlight: number | null;

  /** `total`: this run's valid rows (used only when there is no checkpoint to carry on from). */
  constructor(total: number, resumed: RowCheckpoint | null = null) {
    this.total = resumed?.total ?? total;
    this.done = resumed?.done ?? 0;
    this.failed = resumed?.failed ?? 0;
    this.problems = [...(resumed?.problems ?? [])];
    this.more = resumed?.more ?? 0;
    this.line = resumed?.line ?? 0;
    this.inFlight = null;
    this.resumedAt = resumed?.line ?? 0;
    this.resumedInFlight = resumed?.inFlight ?? null;
  }

  /** Whether this run carries on from an earlier attempt's checkpoint. */
  get resumed(): boolean {
    return this.resumedAt > 0 || this.resumedInFlight !== null;
  }

  /**
   * True when an earlier attempt already finished this row, so it is skipped. The row that was
   * being written when that attempt stopped counts as imported when it now reads as a duplicate
   * (`stillValid` false) and runs again otherwise.
   */
  finishedEarlier(line: number, stillValid: boolean): boolean {
    if (line === this.resumedInFlight) {
      if (stillValid) return false;
      this.done += 1;
      this.line = Math.max(this.line, line);
      return true;
    }
    return line <= this.resumedAt;
  }

  /** About to write this row. */
  begin(line: number): RowCheckpoint {
    this.inFlight = line;
    return this.checkpoint();
  }

  /** The row was imported. */
  imported(line: number): RowCheckpoint {
    this.done += 1;
    return this.finish(line);
  }

  /** The row was not (fully) done; `imported` when it was written but a follow-up failed. */
  problem(line: number, reason: string, imported = false): RowCheckpoint {
    if (imported) this.done += 1;
    else this.failed += 1;
    if (this.problems.length < ROW_PROBLEMS_KEPT) this.problems.push({ line, reason });
    else this.more += 1;
    return this.finish(line);
  }

  /** Rows finished so far (imported or reported), for the progress bar. */
  get finished(): number {
    return this.done + this.failed;
  }

  private finish(line: number): RowCheckpoint {
    this.line = Math.max(this.line, line);
    this.inFlight = null;
    return this.checkpoint();
  }

  checkpoint(): RowCheckpoint {
    return {
      total: this.total,
      line: this.line,
      done: this.done,
      failed: this.failed,
      problems: [...this.problems],
      more: this.more,
      inFlight: this.inFlight,
    };
  }
}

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
