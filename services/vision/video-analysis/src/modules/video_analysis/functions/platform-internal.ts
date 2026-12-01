// Academorix file contract:
// Purpose: the 10-minute tick of the tracking files (ADR 0080 decision 3): every academy's files that owe a rewrite, want a recompute or reached their retention are moved on — submitted, waited for, or deleted (fail closed).
// Boundary: internal endpoint and cron only (no caller); each academy read inside its own tenant transaction; tenant from `known_tenants`.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError } from "encore.dev/log";

import { getOrm } from "../../../database/orm";
import { inTenant } from "../../match_analysis/services/pipeline.service";
import { VideoTrackingStoreRow } from "./platform-entities";
import { tickTrackingStore } from "./tracking-jobs";

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** One pass over every academy's tracking files that have something owed. */
export async function runTrackingTick(now: Date = new Date()): Promise<{ visited: number }> {
  let visited = 0;
  for (const tenantId of await knownTenants())
    try {
      const due = await inTenant(tenantId, (em) =>
        em.find(VideoTrackingStoreRow, {
          state: { $ne: "deleted" },
          $or: [
            { state: "rewrite_pending" },
            { recomputeWanted: true },
            { expiresAt: { $lte: now } },
          ],
        }),
      );
      for (const s of due) {
        await tickTrackingStore(tenantId, String(s.matchId));
        visited++;
      }
    } catch (e) {
      logError("video tracking tick failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return { visited };
}

export const trackingTickEndpoint = api(
  { expose: false, method: "POST", path: "/internal/video/tracking/tick" },
  async (): Promise<{ visited: number }> => runTrackingTick(),
);

export const _videoTrackingTick = new CronJob("video-tracking-tick", {
  title: "Video analysis: move tracking files on (rewrites owed, recomputes, retention)",
  every: "10m",
  endpoint: trackingTickEndpoint,
});
