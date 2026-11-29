import {
  applyJobPatch,
  isBackgroundJobKind,
  isRetryableJob,
  isStaleJob,
  JOB_RESUME_AFTER_MS,
  sweepAction,
  type BackgroundJob,
  type BackgroundJobKind,
  type BackgroundJobStatus,
  type JobConflict,
  type NotificationIntent,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { jobConflictError } from "../../../../../../lib/queued-jobs";
import { announce, memberChange } from "../../../../../../lib/realtime/changes";
import {
  cancelAudit,
  cancelWorkflowRunIn,
  listWorkflowRuns,
  workflowRunDetail,
  workflowScope,
  type WorkflowRunDetailWire,
  type WorkflowRunsWire,
} from "../../../../../../lib/workflow-runs";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish";
import { idempotencyStore } from "../../../infra/cache";
import { deliverIntent } from "../services/core";
import { BackgroundJobRow, type BackgroundJobE } from "../../../database/entities/entities";
import { backgroundJobResume, workflowTick } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { workflows } from "../services/workflows";

/*
 * Background jobs (rows 20.3 / 20.14, V2 / V3; docs/plans/owner-asks-2026-10-17.md §6).
 *
 *   GET  /notifications/jobs              the caller's running jobs and those finished in the last
 *                                         day — the notification centre's "Running" group and the
 *                                         jobs centre
 *   POST /notifications/jobs/:id/retry    run a failed queued job again from its checkpoint (V2)
 *   POST /notifications/jobs/:id/discard  delete a failed queued job's stored input now (ACA-2467):
 *                                         the job can no longer be retried; same rule as retry
 *   startBackgroundJob   (internal)       a service queued long work for the calling member; with
 *                                         a `dedupeKey` / `lockKey` it is refused while a job with
 *                                         the same key runs (V3) and answers that job instead
 *   updateBackgroundJob  (internal)       progress, a heartbeat, or the finish — which drops a
 *                                         done / failed notification into the member's inbox, once
 *                                         per attempt; an export's finish names its file
 *                                         (`fileId`), an import's the page its rows are on (`link`).
 *                                         Fenced by `attempt`: an older attempt's update is ignored
 *                                         and answered with the current attempt (it stops)
 *   notifications-background-jobs   cron, every minute — resumes a queued job whose worker went
 *                                         silent (`background-job-resume`, its service's worker
 *                                         carries on from the checkpoint) or fails it when it can't
 *
 * Tenant and member come from AuthData (the worker passes the starter's on); a job is only ever
 * read, retried or updated by the member who started it. Every change is announced to the
 * member's own live connection (`background_job`), so the jobs centre follows without polling.
 */

const RECENT_MS = 24 * 3_600_000;
const STOPPED = "It stopped responding. Try again.";

function toWire(r: BackgroundJobE, now = new Date()): BackgroundJob {
  const stale = !r.resumable && isStaleJob(r, now);
  const status = stale ? "failed" : (r.status as BackgroundJobStatus);
  const finishedAt = r.finishedAt ?? (stale ? r.updatedAt : null);
  return {
    id: r.id,
    kind: r.kind as BackgroundJobKind,
    label: r.label,
    status,
    done: r.done,
    total: r.total ?? null,
    step: r.step ?? null,
    link: r.link ?? null,
    fileId: r.fileId ?? null,
    error: stale ? STOPPED : (r.error ?? null),
    startedAt: r.startedAt.toISOString(),
    finishedAt: finishedAt?.toISOString() ?? null,
    attempts: r.attempts,
    retryable: isRetryableJob(
      { status, resumable: r.resumable, attempts: r.attempts, finishedAt },
      now,
    ),
  };
}

/** Tell the member's own live connection that one of their jobs changed (never fails the work). */
async function announceJob(tenantId: string, row: BackgroundJobE, op: "create" | "update") {
  await announce(
    recordChanged.publish(memberChange(tenantId, row.userId, "background_job", row.id, op)),
  );
}

/** The done / failed notification of one attempt's finish (deduplicated per job and attempt). */
async function notifyFinished(tenantId: string, row: BackgroundJobE, now: Date): Promise<void> {
  const ok = row.status === "done";
  await deliverIntent(tenantId, {
    category: "account",
    kind: ok ? "job_finished" : "job_failed",
    dedupeKey: row.attempts > 1 ? `job:${row.id}:${row.attempts}` : `job:${row.id}`,
    recipientUserId: row.userId,
    title: ok ? `${row.label} is ready` : `${row.label} didn't finish`,
    body: ok ? "It finished in the background." : (row.error ?? "Something went wrong. Try again."),
    createdAt: now.toISOString(),
    channels: ["in_app"],
    data: { jobId: row.id, link: row.link ?? null, fileId: row.fileId ?? null },
  } as unknown as NotificationIntent);
}

export const backgroundJobs = api(
  { expose: true, auth: true, method: "GET", path: "/notifications/jobs" },
  async (): Promise<{ items: BackgroundJob[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          BackgroundJobRow,
          {
            userId: a.userID as never,
            $or: [
              { status: "running" },
              { finishedAt: { $gte: new Date(now.getTime() - RECENT_MS) } },
            ],
          },
          { orderBy: { startedAt: "desc" }, limit: 20 },
        ),
      );
      return { items: rows.map((r) => toWire(r, now)) };
    }),
);

/** Opaque keys: a producer's hash or scope id, bounded so an index entry stays small. */
function jobKey(v: string | null | undefined): string | null {
  if (v == null || v === "") return null;
  if (v.length > 200 || !/^[\w:./-]+$/.test(v))
    throw coded.invalidArgument("notifications_invalid_argument", "invalid job key");
  return v;
}

/**
 * Under the academy's advisory locks for `keys` (taken in a fixed order, released with the
 * transaction), the running job holding one of them, if any. A job that can never finish (it ran
 * inside a request that is gone, or ran out of attempts) is closed here so it no longer blocks;
 * it is returned in `closed` for its failure notification.
 */
async function holderOf(
  em: EntityManager,
  tenantId: string,
  keys: { dedupeKey: string | null; lockKey: string | null },
  now: Date,
  except?: string,
): Promise<{
  holder: { row: BackgroundJobE; reason: JobConflict["reason"] } | null;
  closed: BackgroundJobE[];
}> {
  const wanted = [
    keys.dedupeKey ? `d:${keys.dedupeKey}` : null,
    keys.lockKey ? `l:${keys.lockKey}` : null,
  ]
    .filter((k): k is string => k !== null)
    .sort();
  if (!wanted.length) return { holder: null, closed: [] };
  for (const k of wanted)
    await em.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `bgj:${tenantId}:${k}`,
    ]);
  const or = [
    ...(keys.dedupeKey ? [{ dedupeKey: keys.dedupeKey }] : []),
    ...(keys.lockKey ? [{ lockKey: keys.lockKey }] : []),
  ];
  const rows = await em.find(
    BackgroundJobRow,
    { status: "running", $or: or, ...(except ? { id: { $ne: except as never } } : {}) },
    { lockMode: LockMode.PESSIMISTIC_WRITE },
  );
  const closed: BackgroundJobE[] = [];
  let holder: { row: BackgroundJobE; reason: JobConflict["reason"] } | null = null;
  for (const r of rows) {
    if (sweepAction(r, now) === "fail") {
      r.status = "failed";
      r.error = STOPPED;
      r.updatedAt = now;
      r.finishedAt = now;
      closed.push(r);
      continue;
    }
    const reason = keys.dedupeKey && r.dedupeKey === keys.dedupeKey ? "duplicate" : "locked";
    if (!holder || (reason === "duplicate" && holder.reason === "locked"))
      holder = { row: r, reason };
  }
  if (closed.length) await em.flush();
  return { holder, closed };
}

interface StartJobRequest {
  kind: BackgroundJobKind;
  label: string;
  total: number | null;
  link: string | null;
  /**
   * V2: the producing service whose worker runs (and can resume) it. Set by a queued job only;
   * left out for work that runs inside the request.
   */
  service?: string | null;
  /** V3: the same file / filters — refused while a job with this key runs in the academy. */
  dedupeKey?: string | null;
  /** V3: the scope this job holds exclusively while it runs (same-kind jobs on one scope). */
  lockKey?: string | null;
  /**
   * The caller's idempotency key (a hash, see `jobIdempotencyKey`): the same key in an academy
   * and kind answers the job it opened the first time, running or finished, and opens nothing.
   * The key is matched WITHOUT the member: the sender must already have bound it to the caller
   * (`jobIdempotencyKey` in lib/queued-jobs.ts hashes the user in); a raw key from two members of
   * one academy would be one job.
   */
  idempotencyKey?: string | null;
}

interface StartJobResponse {
  /** The new job; on a conflict, the running job that holds the key (nothing new was opened). */
  jobId: string;
  conflict?: JobConflict;
  /** True when `idempotencyKey` was seen before: `jobId` is the first job, nothing new was opened. */
  replayed?: boolean;
}

export const startBackgroundJob = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/jobs",
    tags: ["writes-as-caller"],
  },
  async (req: StartJobRequest): Promise<StartJobResponse> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isBackgroundJobKind(req.kind))
        throw coded.invalidArgument("notifications_unknown_job_kind", "unknown job kind");
      const service = req.service ? jobKey(req.service) : null;
      const keys = { dedupeKey: jobKey(req.dedupeKey), lockKey: jobKey(req.lockKey) };
      const idempotencyKey = jobKey(req.idempotencyKey);
      const now = new Date();
      const id = newPublicId("backgroundJob");
      const out = await withTenant(await getOrm(), a, async (em) => {
        if (idempotencyKey) {
          // Serialised per key, so two replays at once see one another's row (the unique index
          // on (tenant, kind, idempotency key) is the backstop).
          await em.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
            `bgj:${a.tenantID}:i:${req.kind}:${idempotencyKey}`,
          ]);
          const first = await em.findOne(BackgroundJobRow, {
            kind: req.kind,
            idempotencyKey,
          });
          if (first) {
            // The same key for a different request (another file) is a mistake, not a replay.
            if (keys.dedupeKey && first.dedupeKey && first.dedupeKey !== keys.dedupeKey)
              throw coded.failedPrecondition(
                "notifications_idempotency_key_reused",
                "this key was already used for a different request",
              );
            return { conflict: null, closed: [], row: first, replayed: true };
          }
        }
        const { holder, closed } = await holderOf(em, a.tenantID, keys, now);
        if (holder) return { conflict: holder, closed, row: null, replayed: false };
        const row = em.create(BackgroundJobRow, {
          id,
          tenantId: a.tenantID,
          userId: a.userID,
          kind: req.kind,
          label: req.label.slice(0, 120),
          status: "running",
          done: 0,
          total: req.total,
          step: null,
          link: req.link,
          fileId: null,
          error: null,
          startedAt: now,
          updatedAt: now,
          finishedAt: null,
          service,
          resumable: service !== null,
          attempts: 1,
          dedupeKey: keys.dedupeKey,
          lockKey: keys.lockKey,
          idempotencyKey,
        });
        await em.flush();
        return { conflict: null, closed, row, replayed: false };
      });
      for (const r of out.closed) {
        await notifyFinished(a.tenantID, r, now);
        await announceJob(a.tenantID, r, "update");
      }
      if (out.conflict) {
        const r = out.conflict.row;
        return {
          jobId: r.id,
          conflict: { reason: out.conflict.reason, jobId: r.id, own: r.userId === a.userID },
        };
      }
      if (out.replayed) return { jobId: out.row!.id, replayed: true };
      await announceJob(a.tenantID, out.row!, "create");
      return { jobId: id };
    }),
);

/**
 * The job a caller's idempotency key opened, if any (a replay asks before it does any work).
 * Read as the caller: another member's key, or another academy's, finds nothing.
 */
export const findJobByIdempotencyKey = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/jobs/by-key",
    tags: ["reads-as-caller"],
  },
  async (req: {
    kind: BackgroundJobKind;
    idempotencyKey: string;
    /** The request's content key: a job that holds the same idempotency key for a different one is a conflict. */
    dedupeKey?: string | null;
  }): Promise<{
    jobId: string | null;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const key = jobKey(req.idempotencyKey);
      if (!key || !isBackgroundJobKind(req.kind)) return { jobId: null };
      const row = await withTenant(await getOrm(), a, (em) =>
        em.findOne(BackgroundJobRow, {
          kind: req.kind,
          idempotencyKey: key,
          userId: a.userID as never,
        }),
      );
      const dedupe = jobKey(req.dedupeKey);
      if (row && dedupe && row.dedupeKey && row.dedupeKey !== dedupe)
        throw coded.failedPrecondition(
          "notifications_idempotency_key_reused",
          "this key was already used for a different request",
        );
      return { jobId: row?.id ?? null };
    }),
);

interface UpdateJobRequest {
  jobId: string;
  done?: number;
  total?: number | null;
  step?: string | null;
  status?: BackgroundJobStatus;
  error?: string | null;
  /** Where the result is (a console path); replaces the link given at the start. */
  link?: string | null;
  /** The file an export made (platform/files); set with the finish. */
  fileId?: string | null;
  /**
   * V2: the attempt sending this. When the job has moved on (a resume or retry started a newer
   * attempt) nothing changes and the answer carries the current `attempts`: the sender stops.
   */
  attempt?: number;
  /** V2: false once the producer no longer keeps the input (a retry could not run). */
  resumable?: boolean;
  /**
   * Let go of the job's idempotency key (a job that could not even be queued, so the client's retry
   * with the same key opens a new job instead of being answered with the dead one). Honoured only on
   * the update that closes a running job as failed; on any other update it is ignored, so a live
   * job's key can never be let go and a retry can never start a duplicate.
   */
  releaseIdempotencyKey?: boolean;
}

export const updateBackgroundJob = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/jobs/update",
    tags: ["writes-as-caller"],
  },
  async (req: UpdateJobRequest): Promise<BackgroundJob> =>
    guard(async () => {
      const a = tenantCaller();
      const now = new Date();
      const { row, finished, changed } = await withTenant(await getOrm(), a, async (em) => {
        // Row lock: progress and the finish can race; the finish must win and notify once.
        const job = await em.findOne(
          BackgroundJobRow,
          { id: req.jobId as never, userId: a.userID as never },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
        );
        if (!job) throw coded.notFound("notifications_job_not_found", "job not found");
        // An older attempt woke up after its job was resumed or retried: it changes nothing.
        if (req.attempt !== undefined && req.attempt !== job.attempts)
          return { row: job, finished: false, changed: false };
        if (req.fileId != null) fromPublicId("file", req.fileId);
        const running = job.status === "running";
        const next = applyJobPatch(
          {
            status: job.status as BackgroundJobStatus,
            done: job.done,
            total: job.total ?? null,
            step: job.step ?? null,
            error: job.error ?? null,
          },
          req,
        );
        job.status = next.status;
        job.done = next.done;
        job.total = next.total;
        job.step = next.step;
        job.error = next.error;
        // The result's link / file are set while the job still runs (with the finish at the
        // latest); a finished job is final.
        if (running && req.link !== undefined) job.link = req.link?.slice(0, 300) ?? null;
        if (running && req.fileId !== undefined) job.fileId = req.fileId;
        if (req.resumable === false) job.resumable = false;
        if (req.releaseIdempotencyKey === true && running && next.status === "failed")
          job.idempotencyKey = null;
        // A heartbeat (no fields) only says the worker is alive.
        if (running) job.updatedAt = now;
        if (next.finished) job.finishedAt = now;
        await em.flush();
        const heartbeat =
          req.done === undefined &&
          req.total === undefined &&
          req.step === undefined &&
          req.status === undefined &&
          req.link === undefined &&
          req.fileId === undefined;
        return { row: job, finished: next.finished, changed: running && !heartbeat };
      });
      if (finished) await notifyFinished(a.tenantID, row, now);
      if (changed) await announceJob(a.tenantID, row, "update");
      return toWire(row, now);
    }),
);

interface RetryJobRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/**
 * Run a failed queued job again (V2): from the checkpoint its last attempt saved, by the service
 * that ran it, as the member (who must be the one who started it). Refused when the job can't be
 * retried (`retryable` false on the wire) or another job now holds its key.
 */
export const retryBackgroundJob = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/jobs/:id/retry" },
  async (req: RetryJobRequest): Promise<BackgroundJob> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("backgroundJob", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "retryBackgroundJob",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The job is the caller's own (userId = caller), which never changes
          // hands; the not-found is its existence.
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const job = await em.findOne(
              BackgroundJobRow,
              { id: req.id as never, userId: a.userID as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!job) throw coded.notFound("notifications_job_not_found", "job not found");
            const retryable = isRetryableJob(
              {
                status: job.status,
                resumable: job.resumable,
                attempts: job.attempts,
                finishedAt: job.finishedAt ?? null,
              },
              now,
            );
            if (!retryable || !job.service)
              throw coded.failedPrecondition(
                "notifications_job_not_retryable",
                "This job can't run again. Start it again from its page.",
              );
            const { holder, closed } = await holderOf(
              em,
              a.tenantID,
              { dedupeKey: job.dedupeKey ?? null, lockKey: job.lockKey ?? null },
              now,
              job.id,
            );
            if (holder)
              return {
                job,
                closed,
                conflict: {
                  reason: holder.reason,
                  jobId: holder.row.id,
                  own: holder.row.userId === a.userID,
                } satisfies JobConflict,
              };
            job.status = "running";
            job.error = null;
            job.finishedAt = null;
            job.attempts += 1;
            job.updatedAt = now;
            await em.flush();
            return { job, closed, conflict: null };
          });
          for (const r of out.closed) {
            await notifyFinished(a.tenantID, r, now);
            await announceJob(a.tenantID, r, "update");
          }
          if (out.conflict) throw jobConflictError(out.conflict);
          await backgroundJobResume.publish({
            version: 1,
            tenantId: a.tenantID,
            jobId: out.job.id,
            service: out.job.service!,
            attempt: out.job.attempts,
          });
          await announceJob(a.tenantID, out.job, "update");
          return toWire(out.job, now);
        },
      );
    }),
);

interface DiscardJobRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/**
 * Discard a failed queued job (ACA-2467): its service deletes the input and checkpoint it kept for
 * "Try again" (an import's rows may hold athletes' and guardians' personal data), and the job
 * can no longer be retried. The same rule as retry: only the member who started it, only while
 * "Try again" is offered. The service is told through `background-job-resume` with `discard`
 * (each producer already subscribes); the audit line carries the job id only.
 */
export const discardBackgroundJob = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/jobs/:id/discard" },
  async (req: DiscardJobRequest): Promise<BackgroundJob> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("backgroundJob", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "discardBackgroundJob",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The job is the caller's own (userId = caller), which never changes
          // hands; the not-found is its existence.
          const now = new Date();
          const job = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(
              BackgroundJobRow,
              { id: req.id as never, userId: a.userID as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row) throw coded.notFound("notifications_job_not_found", "job not found");
            const retryable = isRetryableJob(
              {
                status: row.status,
                resumable: row.resumable,
                attempts: row.attempts,
                finishedAt: row.finishedAt ?? null,
              },
              now,
            );
            if (!retryable || !row.service)
              throw coded.failedPrecondition(
                "notifications_job_not_discardable",
                "There is nothing kept for this job to discard.",
              );
            row.resumable = false;
            row.updatedAt = now;
            await em.flush();
            return row;
          });
          await backgroundJobResume.publish({
            version: 1,
            tenantId: a.tenantID,
            jobId: job.id,
            service: job.service!,
            attempt: job.attempts,
            discard: true,
          });
          await recordAudit(a, a.tenantID, {
            action: "background_job.discarded",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "unknown",
            target: { type: "background_job", id: job.id },
            changes: [{ field: "resumable", before: true, after: false, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announceJob(a.tenantID, job, "update");
          return toWire(job, now);
        },
      );
    }),
);

/**
 * Internal: the jobs sweeper (V2). A queued job silent for `JOB_RESUME_AFTER_MS` is handed back
 * to its service's worker as a new attempt (it carries on from its checkpoint); one that can't be
 * resumed, or ran out of attempts, is failed and its member told. Cross-academy only to find the
 * candidates (ids); each one is then changed inside its own academy.
 */
export const sweepBackgroundJobs = api(
  { expose: false, method: "POST", path: "/internal/notifications/jobs/sweep" },
  async (): Promise<{ resumed: number; failed: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const candidates = await withGlobal(orm, async (em) => {
        await em.execute("select set_config('app.bypass_rls', 'on', true)");
        return em.execute<{ id: string; tenant_id: string }[]>(
          `SELECT id, tenant_id FROM background_jobs
            WHERE status = 'running' AND updated_at < ?
            ORDER BY updated_at LIMIT 200`,
          [new Date(Date.now() - JOB_RESUME_AFTER_MS)],
        );
      });
      let resumed = 0;
      let failed = 0;
      for (const c of candidates) {
        const tenantId = toPublicId("tenant", c.tenant_id);
        const jobId = toPublicId("backgroundJob", c.id);
        try {
          const now = new Date();
          const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
            const job = await em.findOne(
              BackgroundJobRow,
              { id: jobId as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            const action = job ? sweepAction(job, now) : null;
            if (!job || !action) return null;
            if (action === "resume" && job.service) {
              job.attempts += 1;
              job.updatedAt = now;
            } else {
              job.status = "failed";
              job.error = STOPPED;
              job.updatedAt = now;
              job.finishedAt = now;
            }
            await em.flush();
            return { job, action: job.status === "running" ? "resume" : "fail" };
          });
          if (!out) continue;
          if (out.action === "resume") {
            resumed++;
            await backgroundJobResume.publish({
              version: 1,
              tenantId,
              jobId,
              service: out.job.service!,
              attempt: out.job.attempts,
            });
          } else {
            failed++;
            await notifyFinished(tenantId, out.job, now);
          }
          await announceJob(tenantId, out.job, "update");
        } catch (e) {
          warn("background job sweep: one job skipped", {
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
      return { resumed, failed };
    }),
);

export const _backgroundJobs = new CronJob("notifications-background-jobs", {
  title: "Background jobs: resume a queued import / export whose worker stopped, or fail it",
  every: "1m",
  endpoint: sweepBackgroundJobs,
});

/*
 * Durable workflows (BL 14.15, workflows.ts): the engine's two triggers and the runs view.
 *
 *   notifications-workflow-tick   subscription — a poke after a run starts / a receipt lands
 *   notifications-workflows       cron, every minute — timers, the 10-minute WhatsApp waits,
 *                                 retries, crashed-worker leases and outbox leftovers
 *   GET  /notifications/workflow-runs              stuck (default) or recent runs
 *   GET  /notifications/workflow-runs/:id          one run and its step timeline
 *   POST /notifications/workflow-runs/:id/cancel   cancel an open run (workflows.manage)
 *
 * Scope from AuthData only (lib/workflow-runs.ts): the active academy with `workflows.view`, or
 * `system=true` for a platform operator with a second factor.
 */

export const _workflowTick = new Subscription(workflowTick, "notifications-workflow-tick", {
  handler: async () => {
    await (await workflows()).tickUntilIdle();
  },
  maxConcurrency: 2,
});

/** Internal: the workflow sweeper — runs every due step, timer, timeout and retry. */
export const runWorkflows = api(
  { expose: false, method: "POST", path: "/internal/notifications/workflows/tick" },
  async (): Promise<{ handled: number }> => ({
    handled: await (await workflows()).tickUntilIdle(),
  }),
);

export const _workflows = new CronJob("notifications-workflows", {
  title: "Run due workflow steps: WhatsApp receipt timeouts, SMS / email fallback, retries",
  every: "1m",
  endpoint: runWorkflows,
});

const SERVICE = "notifications";

interface WorkflowRunsRequest {
  /** `stuck` (default): failed, or running / compensating and not moved for 15 minutes. */
  view?: Query<"stuck" | "recent">;
  /** Platform operators only: runs without an academy. */
  system?: Query<boolean>;
}

export const workflowRuns = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/notifications/workflow-runs",
    tags: ["operator-system"],
  },
  async (req: WorkflowRunsRequest): Promise<WorkflowRunsWire> =>
    guard(async () => {
      const { scope } = workflowScope(req.system, "workflows.view");
      return listWorkflowRuns(
        SERVICE,
        await workflows(),
        scope,
        req.view === "recent" ? "recent" : "stuck",
      );
    }),
);

interface WorkflowRunRequest {
  id: string;
  system?: Query<boolean>;
}

export const workflowRun = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/notifications/workflow-runs/:id",
    tags: ["operator-system"],
  },
  async (req: WorkflowRunRequest): Promise<WorkflowRunDetailWire> =>
    guard(async () => {
      const { scope } = workflowScope(req.system, "workflows.view");
      return workflowRunDetail(SERVICE, await workflows(), scope, req.id);
    }),
);

interface CancelWorkflowRunRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  system?: Query<boolean>;
}

export const cancelWorkflowRun = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/notifications/workflow-runs/:id/cancel",
    tags: ["operator-system"],
  },
  async (req: CancelWorkflowRunRequest): Promise<WorkflowRunDetailWire> =>
    guard(async () => {
      const { scope, a } = workflowScope(req.system, "workflows.manage");
      const tenant = scope === "system" ? null : scope.tenantID;
      return idempotent(
        idempotencyStore,
        { tenant, actor: idempotencyActor(a), op: "cancelWorkflowRun", key: req.idempotencyKey },
        async () => {
          const out = await cancelWorkflowRunIn(SERVICE, await workflows(), scope, req.id, a);
          if (tenant) await recordAudit(a, tenant, cancelAudit(a, req.id, out, req.idempotencyKey));
          return out;
        },
      );
    }),
);
