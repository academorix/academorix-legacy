import { isSampleSize, type SampleSize, type SampleStatus } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import log from "encore.dev/log";

import { requirePermission, tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { SampleLoadRow, type SampleLoad } from "./entities";
import { getOrm } from "./orm";
import { removeSampleData, SAMPLE_ENGINE_STUB, seedSampleTenant } from "./sample-engine";

/*
 * "Start with sample data" (spec 045 Req 11):
 *
 *   GET    /onboarding/sample   the academy's sample state — every member (the banner shows to all)
 *   POST   /onboarding/sample   load `minimal` or `full` (`none` records nothing) — settings.tenant.edit
 *   DELETE /onboarding/sample   remove the loaded sample, one click — settings.tenant.edit
 *
 * Order: insert `loading` → engine.seed → `loaded` with counts; any engine failure → engine.remove
 * (no partial sample is left) → `failed` with the reason. Each load and removal is audited with the
 * size and the row counts.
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
  /** True while the engine is the INTEGRATION(seed) stub (it creates no rows yet). */
  engineStub: boolean;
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
  engineStub: SAMPLE_ENGINE_STUB,
};

function toWire(row: SampleLoad | null): SampleStateWire {
  if (!row) return NONE;
  return {
    status: row.status as SampleStatus,
    size: row.size as "minimal" | "full",
    loadId: row.id,
    counts: row.counts,
    removedCounts: row.removedCounts ?? null,
    loadedAt: row.loadedAt.toISOString(),
    removedAt: row.removedAt?.toISOString() ?? null,
    error: row.error ?? null,
    engineStub: SAMPLE_ENGINE_STUB,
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

export const onboardingSample = api(
  { expose: true, auth: true, method: "GET", path: "/onboarding/sample" },
  async (): Promise<SampleStateWire> => guard(async () => sampleState(tenantCaller())),
);

interface LoadRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  size: SampleSize;
}

export const loadOnboardingSample = api(
  { expose: true, auth: true, method: "POST", path: "/onboarding/sample" },
  async (req: LoadRequest): Promise<SampleStateWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      if (!isSampleSize(req.size))
        throw APIError.invalidArgument("size must be none, minimal or full");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "loadOnboardingSample", key: req.idempotencyKey },
        async () => {
          if (req.size === "none") return sampleState(a);
          const orm = await getOrm();
          const load = await withTenant(orm, a, async (em) => {
            // One load at a time per academy.
            await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`sample:${a.tenantID}`]);
            const prev = await em.findOne(SampleLoadRow, {}, { orderBy: { loadedAt: "desc" } });
            if (prev && (prev.status === "loaded" || prev.status === "loading"))
              throw APIError.failedPrecondition(
                "Sample data is already loaded. Remove it before loading again.",
              );
            const row = em.create(SampleLoadRow, {
              id: newPublicId("sampleLoad"),
              tenantId: a.tenantID,
              size: req.size,
              status: "loading",
              counts: {},
              removedCounts: null,
              error: null,
              loadedBy: a.userID,
              loadedAt: new Date(),
              removedAt: null,
            });
            await em.flush();
            return row;
          });

          let counts: Record<string, number> = {};
          let error: string | null = null;
          try {
            counts = (await seedSampleTenant({ tenantId: a.tenantID, size: req.size })).counts;
          } catch (e) {
            error = e instanceof Error ? e.message.slice(0, 300) : "sample load failed";
            log.error("onboarding: sample load failed; removing what it created", { error });
            try {
              await removeSampleData({ tenantId: a.tenantID });
            } catch (cleanup) {
              log.error("onboarding: sample cleanup failed", {
                error: cleanup instanceof Error ? cleanup.message : String(cleanup),
              });
            }
          }
          const done = await withTenant(orm, a, async (em) => {
            const row = await em.findOneOrFail(SampleLoadRow, { id: load.id });
            row.status = error ? "failed" : "loaded";
            row.counts = counts;
            row.error = error;
            await em.flush();
            return row;
          });
          if (!error)
            await recordAudit(a, a.tenantID, {
              action: "sample_data.loaded",
              scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
              target: { type: "settings", id: done.id, label: "Sample data" },
              reason: describeCounts(req.size, counts),
              idempotencyKey: req.idempotencyKey,
            });
          return toWire(done);
        },
      );
    }),
);

interface RemoveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

export const removeOnboardingSample = api(
  { expose: true, auth: true, method: "DELETE", path: "/onboarding/sample" },
  async (req: RemoveRequest): Promise<SampleStateWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "removeOnboardingSample", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const current = await latest(a);
          if (!current || (current.status !== "loaded" && current.status !== "failed"))
            throw APIError.notFound("There is no sample data to remove");
          const { counts } = await removeSampleData({ tenantId: a.tenantID });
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
