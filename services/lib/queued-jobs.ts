import {
  importRowsSummary,
  JOB_PROGRESS_EVERY,
  type BackgroundJobKind,
  type BackgroundJobStatus,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";
import type { StructKeyspace } from "encore.dev/storage/cache";

import type { AuthData } from "./auth-data";

/*
 * Queued imports and exports (row 20.14; docs/plans/owner-asks-2026-10-17.md §6).
 *
 * The shape every producer follows (onboarding's sample load is the model):
 *
 *   request   check the caller and the input → open a background job (notifications) → stash
 *             the input in the service's cache → publish `<service>-job-requested` with the
 *             caller's AuthData (captured server-side, never request input) → answer `{ jobId }`
 *   worker    the service's own Subscription calls the service's internal `run…Job` endpoint as
 *             that member (`{ authData: msg.actor }`), so every permission check, tenant filter
 *             and audit inside the work is the same as in a direct request
 *   run       claim the input (once), do the work with progress on the job, then finish the
 *             job: done with a link / file, or failed with an error summary. The finish puts a
 *             done / failed notification in the member's inbox (notifications does that).
 *
 * A small import runs the same `run` step inside the request instead of on the worker.
 *
 * The notifications / files clients are passed in by the calling service: Encore attributes a
 * `~encore/clients` call to the service whose file makes it, so this shared file can't.
 *
 * The stashed input may hold personal data (an import's CSV). It is overwritten with a `claimed`
 * marker the moment the worker takes it (normally seconds later), expires with the keyspace
 * (24 hours, like the idempotency records beside it) and is never logged.
 */

/**
 * `<service>/job-input/:tenant/:job`, `defaultExpiry: expireInHours(24)` — declared in each
 * producing service's cache.ts. The day-long expiry keeps the `claimed` marker for a late
 * redelivery; the input itself is gone at the claim.
 */
export interface JobInputKey {
  tenant: string;
  job: string;
}

export interface JobInputRecord {
  /** Which of the service's handlers runs it; `claimed` once a worker took it. */
  op: string;
  /** The handler's input as JSON; empty once claimed. */
  body: string;
}

export type JobInputStore = StructKeyspace<JobInputKey, JobInputRecord>;

/**
 * `<service>-job-requested` v1 — internal to the publishing service (its own worker is the only
 * subscriber). Ids and the starter's AuthData only; the input itself is in the cache.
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
  }): Promise<{ jobId: string }>;
  updateBackgroundJob(req: {
    jobId: string;
    done?: number;
    total?: number | null;
    step?: string | null;
    status?: BackgroundJobStatus;
    error?: string | null;
    link?: string | null;
    fileId?: string | null;
  }): Promise<unknown>;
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
}

export type JobHandler = (body: string, progress: JobProgress) => Promise<JobOutcome | void>;

const GENERIC = "Something went wrong. Try again.";

/** The sentence the member reads; an unexpected error is logged, never shown. */
function summary(e: unknown): string {
  if (e instanceof JobFailure || e instanceof APIError) return e.message.slice(0, 300) || GENERIC;
  logError("background job failed", { error: e instanceof Error ? e.message : String(e) });
  return GENERIC;
}

function progressOn(jobs: JobsPort, jobId: string): JobProgress {
  let sent = 0;
  return {
    async report(done, step) {
      if (done - sent < JOB_PROGRESS_EVERY && step === undefined) return;
      sent = done;
      await jobs
        .updateBackgroundJob({ jobId, done, ...(step === undefined ? {} : { step }) })
        .catch((e: unknown) =>
          warn("background job: progress not recorded", {
            error: e instanceof Error ? e.message : String(e),
          }),
        );
    },
  };
}

async function finish(
  jobs: JobsPort,
  jobId: string,
  patch: {
    status: "done" | "failed";
    error?: string;
    link?: string | null;
    fileId?: string | null;
  },
): Promise<void> {
  await jobs
    .updateBackgroundJob({ jobId, ...patch })
    .catch((e: unknown) =>
      warn("background job: not closed", { error: e instanceof Error ? e.message : String(e) }),
    );
}

/**
 * Do `work` on an open job and finish it: done (with the outcome's link / file) or failed (with
 * the error summary). `rethrow` (the in-request path) also hands the error back to the caller.
 */
export async function runJob(
  jobs: JobsPort,
  jobId: string,
  work: (progress: JobProgress) => Promise<JobOutcome | void>,
  opts: { rethrow?: boolean } = {},
): Promise<void> {
  let outcome: JobOutcome | void;
  try {
    outcome = await work(progressOn(jobs, jobId));
  } catch (e) {
    await finish(jobs, jobId, { status: "failed", error: summary(e) });
    if (opts.rethrow) throw e;
    return;
  }
  await finish(jobs, jobId, {
    status: "done",
    ...(outcome?.link !== undefined ? { link: outcome.link } : {}),
    ...(outcome?.fileId !== undefined ? { fileId: outcome.fileId } : {}),
  });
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
  /** The service handler that runs it. */
  op: string;
  /** The handler's input (JSON-serialisable). */
  input: unknown;
  /** `(m) => <service>JobRequested.publish(m)` — the topic stays in the service's own file. */
  publish: (m: JobRequestedV1) => Promise<unknown>;
}

/** Open the job, stash its input and hand it to the service's worker. Answers the job id. */
export async function queueJob(o: QueueJobInput): Promise<string> {
  const { jobId } = await o.jobs.startBackgroundJob({
    kind: o.kind,
    label: o.label,
    total: o.total,
    link: o.link,
  });
  try {
    await o.store.set(
      { tenant: o.actor.tenantID, job: jobId },
      { op: o.op, body: JSON.stringify(o.input ?? null) },
    );
    await o.publish({ version: 1, tenantId: o.actor.tenantID, jobId, actor: o.actor });
  } catch (e) {
    // Nothing will ever run it: close the job now so it doesn't sit "Running" until it goes stale.
    await finish(o.jobs, jobId, { status: "failed", error: "It couldn't be queued. Try again." });
    throw e;
  }
  return jobId;
}

/**
 * The worker's step, inside the service's internal `run…Job` endpoint (so the caller is the
 * member who started the job): claim the stashed input and run its handler. At-least-once
 * delivery: an input already claimed is not run a second time; one that expired fails the job.
 */
export async function runQueuedJob(o: {
  jobs: JobsPort;
  store: JobInputStore;
  actor: AuthData & { tenantID: string };
  jobId: string;
  handlers: Record<string, JobHandler>;
}): Promise<void> {
  const key = { tenant: o.actor.tenantID, job: o.jobId };
  let input: JobInputRecord | undefined;
  try {
    input = await o.store.get(key);
  } catch {
    input = undefined;
  }
  if (input?.op === "claimed") return;
  const handler = input ? o.handlers[input.op] : undefined;
  if (!input || !handler) {
    await finish(o.jobs, o.jobId, {
      status: "failed",
      error: "It waited too long to start. Try again.",
    });
    return;
  }
  // The claim replaces the input: the CSV (or filters) leave the cache as the work starts.
  await o.store.set(key, { op: "claimed", body: "" }).catch(() => undefined);
  const body = input.body;
  await runJob(o.jobs, o.jobId, (progress) => handler(body, progress));
}

/** platform/files' cap for an export file (`storeGenerated`). */
const EXPORT_MAX_BYTES = 50 * 1024 * 1024;
const SCAN_POLL_MS = 2_000;
const SCAN_WAIT_MS = 3 * 60_000;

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
): Promise<string> {
  const bytes = Buffer.from(file.content, "utf8");
  if (bytes.length > EXPORT_MAX_BYTES)
    throw new JobFailure("The file is too large. Pick a shorter period or fewer rows.");
  const stored = await files.storeGenerated({
    purpose: "export",
    ownerId: jobId,
    name: file.filename,
    mime: file.contentType,
    base64: bytes.toString("base64"),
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
  return fileId;
}

/**
 * The in-request path for a small import: the same work, recorded as a job that finishes before
 * the response (so the notification centre reads the same for small and large files). The job is
 * best effort here — when it can't be opened the work still runs. An error fails the job and is
 * handed back to the caller.
 */
export async function runInline<T>(
  jobs: JobsPort,
  start: { kind: BackgroundJobKind; label: string; total: number | null; link: string | null },
  work: (progress: JobProgress) => Promise<T>,
): Promise<{ jobId: string | null; value: T }> {
  let jobId: string | null = null;
  try {
    jobId = (await jobs.startBackgroundJob(start)).jobId;
  } catch (e) {
    warn("background job: not opened for an in-request run", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (!jobId) return { jobId, value: await work({ report: async () => undefined }) };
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
