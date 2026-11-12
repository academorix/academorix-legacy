import {
  applyJobPatch,
  isBackgroundJobKind,
  isStaleJob,
  type BackgroundJob,
  type BackgroundJobKind,
  type BackgroundJobStatus,
  type NotificationIntent,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { Subscription } from "encore.dev/pubsub";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import {
  cancelAudit,
  cancelWorkflowRunIn,
  listWorkflowRuns,
  workflowRunDetail,
  workflowScope,
  type WorkflowRunDetailWire,
  type WorkflowRunsWire,
} from "../../lib/workflow-runs";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { deliverIntent } from "./core";
import { BackgroundJobRow, type BackgroundJobE } from "./entities";
import { workflowTick } from "./events";
import { getOrm } from "./orm";
import { workflows } from "./workflows";

/*
 * Background jobs (rows 20.3 / 20.14; docs/plans/owner-asks-2026-10-17.md §6).
 *
 *   GET  /notifications/jobs              the caller's running jobs and those finished in the last
 *                                         day — the notification centre's "Running" group
 *   startBackgroundJob   (internal)       a service queued long work for the calling member
 *   updateBackgroundJob  (internal)       progress, or the finish — which drops a done / failed
 *                                         notification into the member's inbox, once; an export's
 *                                         finish names its file (`fileId`), an import's the page
 *                                         its rows are on (`link`)
 *
 * Tenant and member come from AuthData (the worker passes the starter's on); a job is only ever
 * read or updated by the member who started it. A job silent for `JOB_STALE_MS` reads as failed.
 */

const RECENT_MS = 24 * 3_600_000;

function toWire(r: BackgroundJobE, now = new Date()): BackgroundJob {
  const stale = isStaleJob(r, now);
  return {
    id: r.id,
    kind: r.kind as BackgroundJobKind,
    label: r.label,
    status: stale ? "failed" : (r.status as BackgroundJobStatus),
    done: r.done,
    total: r.total ?? null,
    step: r.step ?? null,
    link: r.link ?? null,
    fileId: r.fileId ?? null,
    error: stale ? "It stopped responding. Try again." : (r.error ?? null),
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? (stale ? r.updatedAt.toISOString() : null),
  };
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

interface StartJobRequest {
  kind: BackgroundJobKind;
  label: string;
  total: number | null;
  link: string | null;
}

export const startBackgroundJob = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/jobs",
    tags: ["writes-as-caller"],
  },
  async (req: StartJobRequest): Promise<{ jobId: string }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isBackgroundJobKind(req.kind)) throw APIError.invalidArgument("unknown job kind");
      const now = new Date();
      const id = newPublicId("backgroundJob");
      await withTenant(await getOrm(), a, async (em) => {
        em.create(BackgroundJobRow, {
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
        });
        await em.flush();
      });
      return { jobId: id };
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
      const { row, finished } = await withTenant(await getOrm(), a, async (em) => {
        // Row lock: progress and the finish can race; the finish must win and notify once.
        const job = await em.findOne(
          BackgroundJobRow,
          { id: req.jobId as never, userId: a.userID as never },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
        );
        if (!job) throw APIError.notFound("job not found");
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
        job.updatedAt = now;
        if (next.finished) job.finishedAt = now;
        await em.flush();
        return { row: job, finished: next.finished };
      });
      if (finished) {
        const ok = row.status === "done";
        await deliverIntent(a.tenantID, {
          category: "account",
          kind: ok ? "job_finished" : "job_failed",
          dedupeKey: `job:${row.id}`,
          recipientUserId: a.userID,
          title: ok ? `${row.label} is ready` : `${row.label} didn't finish`,
          body: ok
            ? "It finished in the background."
            : (row.error ?? "Something went wrong. Try again."),
          createdAt: now.toISOString(),
          channels: ["in_app"],
          data: { jobId: row.id, link: row.link ?? null, fileId: row.fileId ?? null },
        } as unknown as NotificationIntent);
      }
      return toWire(row, now);
    }),
);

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
        { tenant, op: "cancelWorkflowRun", key: req.idempotencyKey },
        async () => {
          const out = await cancelWorkflowRunIn(SERVICE, await workflows(), scope, req.id, a);
          if (tenant) await recordAudit(a, tenant, cancelAudit(a, req.id, out, req.idempotencyKey));
          return out;
        },
      );
    }),
);
