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
import { api, APIError } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { deliverIntent } from "./core";
import { BackgroundJobRow, type BackgroundJobE } from "./entities";
import { getOrm } from "./orm";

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
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/jobs" },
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
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/jobs/update" },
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
