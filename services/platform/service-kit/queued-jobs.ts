import { createHash } from "node:crypto";

import {
  errorCodeOf,
  importRowsSummary,
  JOB_CONFLICT_FIELD,
  JOB_HEARTBEAT_MS,
  JOB_PROGRESS_EVERY,
  parseRowCheckpoint,
  RowRun,
  type BackgroundJobKind,
  type BackgroundJobStatus,
  type JobConflict,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";

import type { AuthData } from "./auth-data";
import { coded } from "./errors";

/*
 * Queued imports and exports (row 20.14, V2 / V3; cbc6fc6270:docs/plans/owner-asks-2026-10-17.md §6).
 *
 * The shape every producer follows (onboarding's sample load is the model):
 *
 *   request   check the caller and the input → open a background job (notifications; refused
 *             with `job_already_running` / `job_scope_locked` and the running job's id while a job
 *             with the same `dedupeKey` / `lockKey` runs) → store the input and the caller's
 *             AuthData in the service's database (`job_inputs`, job-inputs.ts; ACA-2467: never
 *             only in the cache, whose eviction lost queued jobs) → publish
 *             `<service>-job-requested` with that AuthData (captured server-side, never request
 *             input) → answer `{ jobId }`
 *   worker    the service's own Subscription calls the service's internal `run…Job` endpoint as
 *             that member (`{ authData: readStoredAuthData(msg.actor) }`: ids only, ACA-3113, so a
 *             message queued before trace leak lane 1 runs slim too), so every permission check,
 *             tenant filter and audit inside the work is the same as in a direct request
 *   run       lease the input for this attempt, do the work with progress and a heartbeat on the
 *             job, saving a checkpoint as it goes, then finish the job: done with a link / file
 *             (the input and its checkpoint are deleted then), or failed with an error summary
 *             (both kept, at most 24 hours, for "Try again"; ACA-2467). The finish puts a done /
 *             failed notification in the member's inbox.
 *   resume    (V2) a worker that died stops sending heartbeats; notifications' sweeper then
 *             publishes `background-job-resume` with the next attempt, and the service's resume
 *             subscription (`resumeQueuedJob`) runs the job again as the stashed member. The new
 *             attempt carries on from the last checkpoint; an older attempt that wakes up again
 *             is fenced off (its next progress answers a newer attempt and it stops). "Try again"
 *             on a failed job takes the same path; "Discard" sends the same message with
 *             `discard: true`, and the service deletes the input and checkpoint instead.
 *
 * Checkpoints, per kind (what the code allows):
 *   per-row imports (athletes, guardians, teams, staff)   `RowRun`: every row up to a line is
 *             finished, with the counts and problems so far; a resume skips those rows. The row
 *             in flight when the worker died reads as a duplicate on the resume (each row is
 *             idempotent) and is counted, never written twice.
 *   one-transaction imports (opening balances)   none needed: the posting is one transaction
 *             behind a durable idempotency key, so a resume either finds it posted or posts it.
 *   exports (reports, ledger journal, pay-run bank file, marketing library)   the stored file:
 *             once stored, a resume finishes with that file instead of storing another.
 *
 * A small import runs the same `run` step inside the request instead of on the worker (no
 * service, so nothing resumes it: a lost request fails the job after `JOB_STALE_MS`).
 *
 * The notifications / files clients are passed in by the calling service: Encore attributes a
 * `~encore/clients` call to the service whose file makes it, so this shared file can't.
 *
 * The stored input may hold personal data (an import's CSV rows: athletes, guardians). It stays
 * only while the job can still run (CTO, ACA-2467): deleted the moment the job finishes done
 * (also when it couldn't be queued or its handler is unknown); after a failure kept for "Try
 * again" — its day restarts at the failure, matching the retry window — until the first of a
 * retry that finishes done, the member's "Discard", or the service's hourly
 * `<service>-job-inputs-sweep`, which deletes every row 24 hours after its last write (also an
 * orphan: a worker that died, a finish that wasn't recorded; job-inputs.ts). Never logged or
 * audited: the runner's log lines carry the job id and an error's name or code, never its message
 * (a parse or driver error can quote the input).
 */

/**
 * A stored input's key: the academy and the job (`job_inputs (tenant_id, job_id)` in the producing
 * service's database; before ACA-2467 the cache key `<service>/job-input/:tenant/:job`).
 */
export interface JobInputKey {
  tenant: string;
  job: string;
}

export interface JobInputRecord {
  /**
   * Which of the service's handlers runs it. `claimed` marks a record of the first version (its
   * input already gone); `checkpoint` is the sibling record `<job>.checkpoint` (body = the JSON).
   */
  op: string;
  /** The handler's input as JSON. */
  body: string;
  /** V2: the member who started it; a resume runs as them. */
  actor?: AuthData;
  /** V2: the attempt that holds the lease (0 = queued, not started yet). */
  attempt?: number;
}

/**
 * Where a service keeps its jobs' input: `durableJobInputs(...)` (job-inputs.ts) over the
 * service's `job_inputs` table. A read that throws is a store failure, never "no input".
 */
export interface JobInputStore {
  get(key: JobInputKey): Promise<JobInputRecord | undefined>;
  set(key: JobInputKey, value: JobInputRecord): Promise<unknown>;
  delete(...keys: JobInputKey[]): Promise<unknown>;
  /**
   * Atomically hand the input to `value.attempt`: true when this call took it (the stored attempt
   * was older, or nothing was stored and this call wrote it), false when that attempt or a newer one
   * already holds it. A store without it falls back to `set` (not atomic).
   */
  lease?(key: JobInputKey, value: JobInputRecord & { attempt: number }): Promise<boolean>;
}

/**
 * `<service>-job-requested` v1 — internal to the publishing service (its own worker is the only
 * subscriber). Ids and the starter's AuthData only; the input itself is in the service's database.
 */
export interface JobRequestedV1 {
  version: 1;
  tenantId: string;
  jobId: string;
  actor: AuthData;
}

/** The two notifications endpoints a producer needs (`notifications` from `~encore/clients`). */
export interface JobsPort {
  startBackgroundJob(req: {
    kind: BackgroundJobKind;
    label: string;
    total: number | null;
    link: string | null;
    service?: string | null;
    dedupeKey?: string | null;
    lockKey?: string | null;
    idempotencyKey?: string | null;
  }): Promise<{ jobId: string; conflict?: JobConflict; replayed?: boolean }>;
  /** The job a caller's idempotency key opened (a producer that replays asks before any work). */
  findJobByIdempotencyKey?(req: {
    kind: BackgroundJobKind;
    idempotencyKey: string;
    dedupeKey?: string | null;
  }): Promise<{ jobId: string | null }>;
  updateBackgroundJob(req: {
    jobId: string;
    done?: number;
    total?: number | null;
    step?: string | null;
    status?: BackgroundJobStatus;
    error?: string | null;
    link?: string | null;
    fileId?: string | null;
    attempt?: number;
    resumable?: boolean;
    releaseIdempotencyKey?: boolean;
  }): Promise<unknown>;
}

/**
 * The refusal of a job while another holds its key (V3): `job_already_running` (409, the same
 * file / filters) or `job_scope_locked` (412, a job of the same kind holds the scope), with the
 * running job's id in `details` when it is the caller's own, so the console can open it.
 */
export function jobConflictError(c: JobConflict): APIError {
  const e =
    c.reason === "duplicate"
      ? coded.alreadyExists(
          "job_already_running",
          "This is already running. Follow it in your jobs; it carries on in the background.",
        )
      : coded.failedPrecondition(
          "job_scope_locked",
          "Another job of this kind is running for the same place. Try again once it finishes.",
        );
  if (!c.own) return e;
  const prev = (e.details ?? {}) as { fields?: unknown[] };
  return e.withDetails({
    ...prev,
    fields: [...(prev.fields ?? []), { field: JOB_CONFLICT_FIELD, message: c.jobId }],
  });
}

/** A stable, opaque key for a file or a set of filters (V3): never the content itself. */
export function contentKey(...parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 40);
}

/** The two files endpoints an export needs (`files` from `~encore/clients`). */
export interface ExportFilesPort {
  storeGenerated(req: {
    purpose: string;
    ownerId: string;
    name: string;
    mime: string;
    base64: string;
  }): Promise<{ file: { id: string; status: string } }>;
  fileInfo(req: { fileIds: string[] }): Promise<{ files: { id: string; status: string }[] }>;
}

/** What a finished job points at. */
export interface JobOutcome {
  /** Console path where the result is. */
  link?: string | null;
  /** The file an export made. */
  fileId?: string | null;
}

/** A failure whose message is the summary the member reads ("Stopped at line 14: …"). */
export class JobFailure extends Error {}

/**
 * A queued import's rows each stand alone (one bad row never stops the rest). When some were not
 * done the job reads failed, with the lines and why; the rows that were imported stay.
 */
export function failOnRowProblems(
  done: number,
  total: number,
  problems: readonly { line: number; reason: string }[],
): void {
  if (problems.length) throw new JobFailure(importRowsSummary({ done, total, problems }));
}

export interface JobProgress {
  /** Rows / steps finished so far; sent every `JOB_PROGRESS_EVERY` and never fails the work. */
  report(done: number, step?: string | null): Promise<void>;
  /**
   * V2: the checkpoint an earlier attempt of this job saved (a resume or retry), or null on a
   * first run and inside a request.
   */
  readonly resumed: unknown;
  /** V2: save where the work is, so a resume carries on from here. Never fails the work. */
  save(checkpoint: unknown): Promise<void>;
}

/** A progress that reports nowhere and keeps no checkpoint (a job that couldn't be opened). */
export const NO_PROGRESS: JobProgress = {
  report: async () => undefined,
  resumed: null,
  save: async () => undefined,
};

export type JobHandler = (body: string, progress: JobProgress) => Promise<JobOutcome | void>;

/** Thrown inside the work when a newer attempt of the job took over: this one stops quietly. */
export class JobSuperseded extends Error {}

/**
 * A per-row import's bookkeeping on this job (V2): carries on from the saved checkpoint on a
 * resume, and saves one before and after every row. See `RowRun` for the loop.
 */
export function rowRun(progress: JobProgress, total: number) {
  const run = new RowRun(total, parseRowCheckpoint(progress.resumed));
  return {
    run,
    /** Save the checkpoint `step` returned, then report progress (throttled). */
    async step(checkpoint: ReturnType<RowRun["checkpoint"]>, row = true): Promise<void> {
      await progress.save(checkpoint);
      if (row) await progress.report(run.finished);
    },
  };
}

/** A queued import's end: failed with the rows and reasons when some were not done (V2-aware). */
export function failOnRunProblems(run: RowRun): void {
  if (run.problems.length || run.more)
    throw new JobFailure(
      importRowsSummary({
        done: run.done,
        total: run.total,
        problems: run.problems,
        more: run.more,
      }),
    );
}

const GENERIC = "Something went wrong. Try again.";

/**
 * What a log line may say about an error inside a job: its name and code, never its message. A
 * job's work parses the stored input, and a parse or driver error quotes it (`JSON.parse` shows a
 * slice of the text; a database error carries the statement with its parameters) — an import's
 * CSV rows must never reach a log (ACA-2467).
 */
export function errorShape(e: unknown): { error: string; code?: string } {
  if (!(e instanceof Error)) return { error: typeof e };
  const code = (e as { code?: unknown }).code;
  return {
    error: e.name || "Error",
    ...(typeof code === "string" && /^[\w.-]{1,64}$/.test(code) ? { code } : {}),
  };
}

/** The sentence the member reads; an unexpected error is logged (its shape only), never shown. */
function summary(e: unknown, jobId: string): string {
  if (e instanceof JobFailure || e instanceof APIError) return e.message.slice(0, 300) || GENERIC;
  logError("background job failed", { jobId, ...errorShape(e) });
  return GENERIC;
}

/** Whether an update's answer says a newer attempt holds the job. */
function supersededBy(answer: unknown, attempt: number | undefined): boolean {
  if (attempt === undefined || !answer || typeof answer !== "object") return false;
  const n = (answer as { attempts?: unknown }).attempts;
  return typeof n === "number" && n !== attempt;
}

interface Attempt {
  /** The attempt this worker runs (undefined inside a request: no fencing). */
  attempt?: number;
  /** The checkpoint an earlier attempt saved. */
  resumed?: unknown;
  /** Where checkpoints are saved (the service's job-input store), when the job can be resumed. */
  saveCheckpoint?: (checkpoint: unknown) => Promise<void>;
}

function progressOn(jobs: JobsPort, jobId: string, at: Attempt, state: { superseded: boolean }) {
  let sent = 0;
  const progress: JobProgress = {
    resumed: at.resumed ?? null,
    async report(done, step) {
      if (state.superseded) throw new JobSuperseded();
      if (done - sent < JOB_PROGRESS_EVERY && step === undefined) return;
      sent = done;
      const answer = await jobs
        .updateBackgroundJob({
          jobId,
          done,
          ...(step === undefined ? {} : { step }),
          ...(at.attempt === undefined ? {} : { attempt: at.attempt }),
        })
        .catch((e: unknown) => {
          warn("background job: progress not recorded", { jobId, ...errorShape(e) });
          return null;
        });
      if (supersededBy(answer, at.attempt)) {
        state.superseded = true;
        throw new JobSuperseded();
      }
    },
    async save(checkpoint) {
      if (state.superseded) throw new JobSuperseded();
      if (!at.saveCheckpoint) return;
      try {
        await at.saveCheckpoint(checkpoint);
      } catch (e) {
        if (e instanceof JobSuperseded) {
          state.superseded = true;
          throw e;
        }
        warn("background job: checkpoint not saved", { jobId, ...errorShape(e) });
      }
    },
  };
  return progress;
}

async function finish(
  jobs: JobsPort,
  jobId: string,
  patch: {
    status: "done" | "failed";
    error?: string;
    link?: string | null;
    fileId?: string | null;
    attempt?: number;
    resumable?: boolean;
    releaseIdempotencyKey?: boolean;
  },
): Promise<"closed" | "superseded" | "unknown"> {
  const answer = await jobs.updateBackgroundJob({ jobId, ...patch }).catch((e: unknown) => {
    warn("background job: not closed", { jobId, ...errorShape(e) });
    return null;
  });
  if (answer === null) return "unknown";
  return supersededBy(answer, patch.attempt) ? "superseded" : "closed";
}

/**
 * Do `work` on an open job and finish it: done (with the outcome's link / file) or failed (with
 * the error summary). `rethrow` (the in-request path) also hands the error back to the caller.
 * A queued attempt (`at.attempt`) sends a heartbeat every `JOB_HEARTBEAT_MS` while it works and
 * stops quietly when a newer attempt took the job over. Answers how the attempt ended
 * (`unknown`: the finish could not be recorded, so the job still reads running).
 */
export async function runJob(
  jobs: JobsPort,
  jobId: string,
  work: (progress: JobProgress) => Promise<JobOutcome | void>,
  opts: { rethrow?: boolean } & Attempt = {},
): Promise<"done" | "failed" | "superseded" | "unknown"> {
  const state = { superseded: false };
  const progress = progressOn(jobs, jobId, opts, state);
  const beat =
    opts.attempt === undefined
      ? null
      : setInterval(() => {
          void jobs
            .updateBackgroundJob({ jobId, attempt: opts.attempt })
            .then((answer) => {
              if (supersededBy(answer, opts.attempt)) state.superseded = true;
            })
            .catch(() => undefined);
        }, JOB_HEARTBEAT_MS);
  let outcome: JobOutcome | void;
  try {
    outcome = await work(progress);
  } catch (e) {
    if (beat) clearInterval(beat);
    if (e instanceof JobSuperseded || state.superseded) return "superseded";
    const closed = await finish(jobs, jobId, {
      status: "failed",
      error: summary(e, jobId),
      ...(opts.attempt === undefined ? {} : { attempt: opts.attempt }),
    });
    if (opts.rethrow) throw e;
    return closed === "closed" ? "failed" : closed;
  }
  if (beat) clearInterval(beat);
  if (state.superseded) return "superseded";
  const closed = await finish(jobs, jobId, {
    status: "done",
    ...(outcome?.link !== undefined ? { link: outcome.link } : {}),
    ...(outcome?.fileId !== undefined ? { fileId: outcome.fileId } : {}),
    ...(opts.attempt === undefined ? {} : { attempt: opts.attempt }),
  });
  return closed === "closed" ? "done" : closed;
}

export interface QueueJobInput {
  jobs: JobsPort;
  store: JobInputStore;
  /** The caller (the job's owner; the worker runs as them). */
  actor: AuthData & { tenantID: string };
  kind: BackgroundJobKind;
  /** What the member started, in their words ("Athlete import"). */
  label: string;
  total: number | null;
  /** Console path shown with the job (an import's list page); an export's is set by its file. */
  link: string | null;
  /** The Encore service queuing it: its resume subscription picks it up again (V2). */
  service: string;
  /** The service handler that runs it. */
  op: string;
  /** The handler's input (JSON-serialisable). */
  input: unknown;
  /**
   * V3: the same work (`contentKey(op, file)`), refused while a job with this key runs in the
   * academy. An export's key includes the member: two people may export the same thing.
   */
  dedupeKey?: string | null;
  /** V3: the scope this job holds exclusively while it runs (e.g. `importAthletes:<scope>`). */
  lockKey?: string | null;
  /**
   * The client's idempotency key: the same key is the same job for good (a durable unique key in
   * notifications), so a replay answers the first job's id even when the response cache is gone.
   */
  idempotencyKey?: string | null;
  /** `(m) => <service>JobRequested.publish(m)` — the topic stays in the service's own file. */
  publish: (m: JobRequestedV1) => Promise<unknown>;
}

/** The stored form of a client's idempotency key: a hash with the caller (fixed length, no key). */
export function jobIdempotencyKey(actor: Pick<AuthData, "userID">, key: string): string {
  return createHash("sha256").update(`${actor.userID}\n${key}`).digest("hex");
}

/** The job this caller's idempotency key already opened, or null (also null without the port). */
export async function jobOfIdempotencyKey(o: {
  jobs: JobsPort;
  actor: Pick<AuthData, "userID">;
  kind: BackgroundJobKind;
  idempotencyKey: string;
  /** The request's content key: the same idempotency key for a different one answers a conflict. */
  dedupeKey?: string | null;
}): Promise<string | null> {
  if (!o.jobs.findJobByIdempotencyKey) return null;
  const r = await o.jobs.findJobByIdempotencyKey({
    kind: o.kind,
    idempotencyKey: jobIdempotencyKey(o.actor, o.idempotencyKey),
    dedupeKey: o.dedupeKey ?? null,
  });
  return r.jobId;
}

/** Open the job, stash its input and hand it to the service's worker. Answers the job id. */
export async function queueJob(o: QueueJobInput): Promise<string> {
  const started = await o.jobs.startBackgroundJob({
    kind: o.kind,
    label: o.label,
    total: o.total,
    link: o.link,
    service: o.service,
    dedupeKey: o.dedupeKey ?? null,
    lockKey: o.lockKey ?? null,
    idempotencyKey: o.idempotencyKey ? jobIdempotencyKey(o.actor, o.idempotencyKey) : null,
  });
  if (started.conflict) throw jobConflictError(started.conflict);
  const jobId = started.jobId;
  // A replay: the first call already stashed the input and published the work.
  if (started.replayed) return jobId;
  const key = { tenant: o.actor.tenantID, job: jobId };
  try {
    await o.store.set(key, {
      op: o.op,
      body: JSON.stringify(o.input ?? null),
      actor: o.actor,
      attempt: 0,
    });
    await o.publish({ version: 1, tenantId: o.actor.tenantID, jobId, actor: o.actor });
  } catch (e) {
    // Nothing will ever run it: delete what was stored (ACA-2467; the sweep is the backstop when
    // this delete fails too) and close the job now so it doesn't sit "Running" until it goes stale.
    await o.store.delete(key).catch(() => undefined);
    await finish(o.jobs, jobId, {
      status: "failed",
      error: "It couldn't be queued. Try again.",
      resumable: false,
      // The client's retry with the same key must open a new job, not get this dead one back.
      releaseIdempotencyKey: o.idempotencyKey ? true : undefined,
    });
    throw e;
  }
  return jobId;
}

const checkpointKey = (tenant: string, job: string): JobInputKey => ({
  tenant,
  job: `${job}.checkpoint`,
});

/**
 * The worker's step, inside the service's internal `run…Job` endpoint (so the caller is the
 * member who started the job): lease the stashed input for this attempt and run its handler,
 * from the last checkpoint when an earlier attempt saved one. At-least-once delivery: an attempt
 * already leased (a redelivery) is not run a second time; an input that is gone fails the job.
 * The first publish runs attempt 1; resumes and retries carry their own (`background-job-resume`).
 */
export async function runQueuedJob(o: {
  jobs: JobsPort;
  store: JobInputStore;
  actor: AuthData & { tenantID: string };
  jobId: string;
  /** The attempt to run (1 on the first publish). */
  attempt?: number;
  handlers: Record<string, JobHandler>;
}): Promise<void> {
  const attempt = o.attempt ?? 1;
  const key = { tenant: o.actor.tenantID, job: o.jobId };
  // A store that can't be read throws here (ACA-2467): the job is left running, not failed as
  // "waited too long", so notifications' sweeper resumes it once the store answers again.
  const input: JobInputRecord | undefined = await o.store.get(key);
  if (input?.op === "claimed") return;
  // This attempt (or a newer one) already has it: a redelivery.
  if (input && (input.attempt ?? 0) >= attempt) return;
  const handler = input ? o.handlers[input.op] : undefined;
  if (!input || !handler) {
    // Nothing this service can run: whatever is stored for it goes now (ACA-2467).
    if (input) await o.store.delete(key, checkpointKey(key.tenant, key.job)).catch(() => undefined);
    await finish(o.jobs, o.jobId, {
      status: "failed",
      error:
        attempt > 1
          ? "Its file is no longer kept. Start it again."
          : "It waited too long to start. Try again.",
      attempt,
      resumable: false,
    });
    return;
  }
  // Take the lease. Two deliveries of the same attempt (the queued message and a direct call, or a
  // redelivery) can both pass the read above before either writes; a store with `lease` lets only
  // one of them through, so the rows are never written by two runners at once.
  if (o.store.lease) {
    if (!(await o.store.lease(key, { ...input, attempt }))) return;
  } else await o.store.set(key, { ...input, attempt }).catch(() => undefined);
  const cpKey = checkpointKey(key.tenant, key.job);
  /** The saved checkpoint, null when there is none, "unreadable" when the store didn't answer. */
  const readCheckpoint = async (): Promise<
    { attempt: number; at: unknown } | null | "unreadable"
  > => {
    try {
      const rec = await o.store.get(cpKey);
      if (rec?.op !== "checkpoint") return null;
      const v = JSON.parse(rec.body) as { attempt?: unknown; at?: unknown };
      return { attempt: typeof v.attempt === "number" ? v.attempt : 0, at: v.at ?? null };
    } catch {
      return "unreadable";
    }
  };
  // Whether this attempt has a checkpoint stored: once it has, a checkpoint that is gone means the
  // job finished (done or failed) and its input was deleted — this attempt is stale and must not
  // write it back (ACA-2467: no orphan left for the sweep).
  let wrote = false;
  const writeCheckpoint = async (at: unknown) => {
    await o.store.set(cpKey, {
      op: "checkpoint",
      body: JSON.stringify({ attempt, at: at ?? null }),
    });
    wrote = true;
  };
  // A resume carries on from the last checkpoint and claims it, so an older attempt that wakes
  // up can no longer overwrite it.
  const earlier = attempt > 1 ? await readCheckpoint() : null;
  const resumed =
    earlier && earlier !== "unreadable" && earlier.attempt <= attempt ? earlier.at : null;
  if (attempt > 1) await writeCheckpoint(resumed).catch(() => undefined);
  const body = input.body;
  const ended = await runJob(o.jobs, o.jobId, (progress) => handler(body, progress), {
    attempt,
    resumed,
    saveCheckpoint: async (cp) => {
      const held = await readCheckpoint();
      if (held === null ? wrote : held !== "unreadable" && held.attempt > attempt)
        throw new JobSuperseded();
      await writeCheckpoint(cp);
    },
  });
  // Done (a first run or a retry): the input and its checkpoint are deleted now (ACA-2467).
  if (ended === "done") {
    await o.store.delete(key, checkpointKey(key.tenant, key.job)).catch(() => undefined);
    return;
  }
  // Failed: both kept for "Try again", rewritten so their day starts at the failure (the retry
  // window is a day from the finish). Discard or the hourly sweep deletes them.
  if (ended === "failed") {
    await o.store.set(key, { ...input, attempt }).catch(() => undefined);
    const held = await readCheckpoint();
    if (held && held !== "unreadable" && held.attempt === attempt)
      await writeCheckpoint(held.at).catch(() => undefined);
  }
  // Unknown (the finish wasn't recorded): kept, so the resume finishes it from the checkpoint.
  // Superseded: the newer attempt owns it.
}

/** `background-job-resume` v1 (notifications/events.ts), as a producer's subscription sees it. */
export interface JobResumeMessage {
  tenantId: string;
  jobId: string;
  service: string;
  attempt: number;
  /** The member discarded the failed job (ACA-2467): delete what is stored, run nothing. */
  discard?: boolean;
}

/**
 * A producer's resume subscription (V2): when the message is for this service, run the job's
 * next attempt as the member who started it (read from the stash, never from the message).
 * Nothing stashed (it expired, or it was an in-request job): nothing to run, and notifications
 * fails the job once its attempts are used up. A discard deletes the stored input and checkpoint
 * instead (a failed delete throws, so the message is delivered again).
 */
export async function resumeQueuedJob(o: {
  service: string;
  store: JobInputStore;
  msg: JobResumeMessage;
  run: (actor: AuthData, req: { jobId: string; attempt: number }) => Promise<unknown>;
}): Promise<void> {
  if (o.msg.service !== o.service) return;
  if (o.msg.discard) {
    await o.store.delete(
      { tenant: o.msg.tenantId, job: o.msg.jobId },
      checkpointKey(o.msg.tenantId, o.msg.jobId),
    );
    return;
  }
  let input: JobInputRecord | undefined;
  try {
    input = await o.store.get({ tenant: o.msg.tenantId, job: o.msg.jobId });
  } catch {
    input = undefined;
  }
  if (!input?.actor || input.actor.tenantID !== o.msg.tenantId) return;
  await o.run(input.actor, { jobId: o.msg.jobId, attempt: o.msg.attempt });
}

/** platform/files' cap for an export file (`storeGenerated`). */
const EXPORT_MAX_BYTES = 50 * 1024 * 1024;
const SCAN_POLL_MS = 2_000;
const SCAN_WAIT_MS = 3 * 60_000;
/** What a finished-too-early export reads when the environment has no virus scanner (ACA-2223). */
export const EXPORT_SCANNING_UNAVAILABLE =
  "Exports aren't available yet: files can't be checked for viruses here, so none is made.";

/**
 * Store an export's file (purpose `export`: its uploader — the member who started the job — is
 * the only reader; removed after a day) and wait for the virus-scan verdict, so the finished
 * job's download works at once. A quarantined file fails the job; a verdict still pending after
 * three minutes finishes it anyway (the download answers "still being checked" until it lands).
 */
export async function storeExportFile(
  files: ExportFilesPort,
  jobId: string,
  file: { filename: string; contentType: string; content: string },
  /** V2: the job's progress — a resume finishes with the file an earlier attempt stored. */
  progress?: JobProgress,
): Promise<string> {
  const earlier = exportCheckpoint(progress?.resumed);
  if (earlier) return earlier;
  const bytes = Buffer.from(file.content, "utf8");
  if (bytes.length > EXPORT_MAX_BYTES)
    throw new JobFailure("The file is too large. Pick a shorter period or fewer rows.");
  const stored = await files
    .storeGenerated({
      purpose: "export",
      ownerId: jobId,
      name: file.filename,
      mime: file.contentType,
      base64: bytes.toString("base64"),
    })
    .catch((e: unknown) => {
      // ACA-2223: no virus scanner here, so nothing is stored. Say so in the job's own words, not
      // the upload sentence ("Uploads aren't available yet"), and do not retry.
      if (e instanceof APIError && errorCodeOf(e.details) === "files_scanning_unavailable")
        throw new JobFailure(EXPORT_SCANNING_UNAVAILABLE);
      throw e;
    });
  const fileId = stored.file.id;
  let status = stored.file.status;
  const until = Date.now() + SCAN_WAIT_MS;
  while (status === "scanning" && Date.now() < until) {
    await new Promise((r) => setTimeout(r, SCAN_POLL_MS));
    status = (await files.fileInfo({ fileIds: [fileId] })).files[0]?.status ?? "missing";
  }
  if (status !== "clean" && status !== "scanning")
    throw new JobFailure("The file didn't pass the virus check, so it wasn't kept. Try again.");
  await progress?.save({ fileId });
  return fileId;
}

/** An export's checkpoint: the file an earlier attempt stored and that passed its scan. */
function exportCheckpoint(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  const id = (v as { fileId?: unknown }).fileId;
  return typeof id === "string" && /^fil_[\w-]+$/.test(id) ? id : null;
}

/**
 * The in-request path for a small import: the same work, recorded as a job that finishes before
 * the response (so the notification centre reads the same for small and large files). The job is
 * best effort here — when it can't be opened the work still runs. An error fails the job and is
 * handed back to the caller.
 */
export async function runInline<T>(
  jobs: JobsPort,
  start: {
    kind: BackgroundJobKind;
    label: string;
    total: number | null;
    link: string | null;
    /** V3: refused while a job with the same key runs (an in-request import holds it too). */
    dedupeKey?: string | null;
    lockKey?: string | null;
  },
  work: (progress: JobProgress) => Promise<T>,
): Promise<{ jobId: string | null; value: T }> {
  let started: Awaited<ReturnType<JobsPort["startBackgroundJob"]>> | null = null;
  try {
    started = await jobs.startBackgroundJob(start);
  } catch (e) {
    warn("background job: not opened for an in-request run", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (started?.conflict) throw jobConflictError(started.conflict);
  const jobId = started?.jobId ?? null;
  if (!jobId) return { jobId, value: await work(NO_PROGRESS) };
  let value: T | undefined;
  await runJob(
    jobs,
    jobId,
    async (progress) => {
      value = await work(progress);
    },
    { rethrow: true },
  );
  return { jobId, value: value as T };
}
