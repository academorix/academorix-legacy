import { isSampleSize, isStaleJob, type SampleSize, type SampleStatus } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications, tenancy } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { ActionContext } from "#lib/kit/action";
import { readStoredAuthData } from "#lib/stored-auth-data";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { SampleLoadRow, type SampleLoad } from "../../../database/entities/entities";
import {
  sampleLoadRequested,
  type SampleLoadRequestedV1,
} from "../events/sample-load-requested.event";
import { getOrm } from "../../../database/orm";

/*
 * "Start with sample data" (spec 045 Req 11):
 *
 *   GET    /onboarding/sample   the academy's sample state — every member (the banner shows to all)
 *   POST   /onboarding/sample   queue a `minimal` or `full` load (`none` records nothing) and return
 *                                at once with `loading` — settings.tenant.edit
 *   DELETE /onboarding/sample   remove the loaded sample, one click — settings.tenant.edit
 *
 * Order: insert `loading` → open a background job (notifications) → publish
 * `sample-load-requested` → (worker, as the member) engine.seed with progress on the job →
 * `loaded` with counts; any engine failure → engine.remove (no partial sample is left) → `failed`
 * with the reason; the job's finish puts a done / failed notification in the member's inbox.
 * A load silent past `JOB_STALE_MS` reads as failed and may be retried. Each load and removal is
 * audited with the size and the row counts.
 */

export interface SampleStateWire {
  status: SampleStatus;
  size: "minimal" | "full" | null;
  loadId: string | null;
  counts: Record<string, number>;
  removedCounts: Record<string, number> | null;
  loadedAt: string | null;
  removedAt: string | null;
  error: string | null;
}

const NONE: SampleStateWire = {
  status: "none",
  size: null,
  loadId: null,
  counts: {},
  removedCounts: null,
  loadedAt: null,
  removedAt: null,
  error: null,
};

/** A load still `loading` long after it started lost its worker: it reads (and acts) as failed. */
export function isStaleLoad(row: Pick<SampleLoad, "status" | "loadedAt">, now: Date): boolean {
  return isStaleJob(
    { status: row.status === "loading" ? "running" : row.status, updatedAt: row.loadedAt },
    now,
  );
}

/** A new load may start when there is none, or the last one was removed, failed or went stale. */
export function canStartLoad(prev: Pick<SampleLoad, "status" | "loadedAt">, now: Date): boolean {
  if (prev.status === "loaded") return false;
  return prev.status !== "loading" || isStaleLoad(prev, now);
}

function toWire(row: SampleLoad | null, now = new Date()): SampleStateWire {
  if (!row) return NONE;
  const stale = isStaleLoad(row, now);
  return {
    status: stale ? "failed" : (row.status as SampleStatus),
    size: row.size as "minimal" | "full",
    loadId: row.id,
    counts: row.counts,
    removedCounts: row.removedCounts ?? null,
    loadedAt: row.loadedAt.toISOString(),
    removedAt: row.removedAt?.toISOString() ?? null,
    error: stale ? "Loading stopped responding. Try again." : (row.error ?? null),
  };
}

async function latest(a: { tenantID: string }): Promise<SampleLoad | null> {
  return withTenant(await getOrm(), a, (em) =>
    em.findOne(SampleLoadRow, {}, { orderBy: { loadedAt: "desc" } }),
  );
}

export async function sampleState(a: { tenantID: string }): Promise<SampleStateWire> {
  return toWire(await latest(a));
}

const describeCounts = (size: string, counts: Record<string, number>) =>
  [`size=${size}`, ...Object.entries(counts).map(([k, n]) => `${k}=${n}`)].join("; ");

/** `GET /onboarding/sample` (generated wrapper): the newest load, or `none`. Every member may read. */
export async function sampleStateHandler({ em }: ActionContext): Promise<SampleStateWire> {
  return toWire(await em.findOne(SampleLoadRow, {}, { orderBy: { loadedAt: "desc" } }));
}

interface LoadRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  size: SampleSize;
}

export const loadOnboardingSample = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/onboarding/sample" },
  async (req: LoadRequest): Promise<SampleStateWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (!isSampleSize(req.size))
        throw coded.invalidArgument(
          "onboarding_size_must_be_none_minimal",
          "size must be none, minimal or full",
        );
      const size = req.size;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "loadOnboardingSample",
          key: req.idempotencyKey,
        },
        async () => {
          if (size === "none") return sampleState(a);
          const now = new Date();
          const load = await withTenant(await getOrm(), a, async (em) => {
            // One load at a time per academy.
            await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`sample:${a.tenantID}`]);
            const prev = await em.findOne(SampleLoadRow, {}, { orderBy: { loadedAt: "desc" } });
            if (prev && !canStartLoad(prev, now))
              throw coded.failedPrecondition(
                "onboarding_failed_precondition",
                prev.status === "loading"
                  ? "Sample data is already loading."
                  : "Sample data is already loaded. Remove it before loading again.",
              );
            const row = em.create(SampleLoadRow, {
              id: newPublicId("sampleLoad"),
              tenantId: a.tenantID,
              size,
              status: "loading",
              counts: {},
              removedCounts: null,
              error: null,
              loadedBy: a.userID,
              loadedAt: now,
              removedAt: null,
            });
            await em.flush();
            return row;
          });
          // Row 20.3: the seed makes dozens of owner calls — too long for one request. It runs
          // in the background; the member follows it in the notification centre.
          let jobId: string | null = null;
          try {
            jobId = (
              await notifications.startBackgroundJob({
                kind: "sample_data",
                label: size === "full" ? "Sample data (full)" : "Sample data",
                total: null,
                link: "/athletes",
              })
            ).jobId;
          } catch (e) {
            warn("onboarding: no background job for the sample load", {
              error: e instanceof Error ? e.message : String(e),
            });
          }
          await sampleLoadRequested.publish({
            version: 1,
            loadId: load.id,
            tenantId: a.tenantID,
            size,
            jobId,
            idempotencyKey: req.idempotencyKey,
            actor: a,
          });
          return toWire(load, now);
        },
      );
    }),
);

/**
 * The background worker: seed as the member who asked, then record, audit and notify. Its
 * subscription (`onboarding-sample-load`) is generated into subscriptions.ts: the seed takes up
 * to a few minutes (ackDeadline 10m); a failure is recorded (and cleaned up), never retried
 * blindly (maxRetries 0), the member loads again. A redelivery finds the load finished and returns.
 */
export async function runSampleLoad(msg: SampleLoadRequestedV1): Promise<void> {
  // Ids only (ACA-3113): a message queued before trace leak lane 1 may still carry the name.
  const a = readStoredAuthData(msg.actor);
  const as = { authData: a };
  const orm = await getOrm();
  const tenant = { tenantID: msg.tenantId };
  const current = await withTenant(orm, tenant, (em) =>
    em.findOne(SampleLoadRow, { id: msg.loadId as never }),
  );
  // At-least-once delivery: a load that already finished is not run again.
  if (!current || current.status !== "loading") return;

  let counts: Record<string, number> = {};
  let errorMsg: string | null = null;
  try {
    counts = (await tenancy.seedSampleTenant({ size: msg.size, jobId: msg.jobId }, as)).counts;
  } catch (e) {
    errorMsg = e instanceof Error ? e.message.slice(0, 300) : "sample load failed";
    error("onboarding: sample load failed; removing what it created", { error: errorMsg });
    try {
      await tenancy.removeSampleData(as);
    } catch (cleanup) {
      error("onboarding: sample cleanup failed", {
        error: cleanup instanceof Error ? cleanup.message : String(cleanup),
      });
    }
  }
  const done = await withTenant(orm, tenant, async (em) => {
    const row = await em.findOneOrFail(SampleLoadRow, { id: msg.loadId as never });
    row.status = errorMsg ? "failed" : "loaded";
    row.counts = counts;
    row.error = errorMsg;
    await em.flush();
    return row;
  });
  if (!errorMsg)
    await recordAudit(a, msg.tenantId, {
      action: "sample_data.loaded",
      scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
      target: { type: "settings", id: done.id, label: "Sample data" },
      reason: describeCounts(msg.size, counts),
      idempotencyKey: msg.idempotencyKey,
    });
  if (msg.jobId)
    await notifications
      .updateBackgroundJob(
        { jobId: msg.jobId, status: errorMsg ? "failed" : "done", error: errorMsg },
        as,
      )
      .catch((e: unknown) =>
        warn("onboarding: sample job not closed", {
          error: e instanceof Error ? e.message : String(e),
        }),
      );
}

/*
 * Written by hand, not generated: the subscription must live in the module the test process loads
 * with the handler (an `encore test` process imports only the endpoint files it calls, so a
 * subscription in a generated subscriptions.ts is never registered there and its messages are never
 * delivered). The seed takes up to a few minutes; a failure is recorded (and cleaned up), never
 * retried blindly: the member loads again. A redelivery finds the load finished and returns.
 */
export const _sampleLoadWorker = new Subscription(sampleLoadRequested, "onboarding-sample-load", {
  handler: runSampleLoad,
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

interface RemoveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

export const removeOnboardingSample = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/onboarding/sample" },
  async (req: RemoveRequest): Promise<SampleStateWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeOnboardingSample",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found says there is no sample load to
          // remove.
          const orm = await getOrm();
          const current = await latest(a);
          const removable =
            current &&
            (current.status === "loaded" ||
              current.status === "failed" ||
              isStaleLoad(current, new Date()));
          if (!current || !removable)
            throw coded.notFound(
              "onboarding_there_is_no_sample_data",
              "There is no sample data to remove",
            );
          const { counts } = await tenancy.removeSampleData();
          const done = await withTenant(orm, a, async (em) => {
            const row = await em.findOneOrFail(SampleLoadRow, { id: current.id });
            row.status = "removed";
            row.removedCounts = counts;
            row.removedAt = new Date();
            await em.flush();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "sample_data.removed",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "settings", id: done.id, label: "Sample data" },
            reason: describeCounts(done.size, counts),
            idempotencyKey: req.idempotencyKey,
          });
          return toWire(done);
        },
      );
    }),
);
