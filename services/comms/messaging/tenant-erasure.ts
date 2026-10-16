import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import {
  tenantErasureHandler,
  type ErasureContext,
  type ErasurePlan,
} from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and messaging erases its rows (lib/tenant-erasure.ts).
 *
 * Message bodies are safeguarding evidence with their own retention (`retain_until`: 7 years
 * when a minor is on the thread, 2 years otherwise — the trigger refuses an earlier delete, for
 * everyone). So at erasure: every message already past `retain_until` goes, threads left
 * without messages go with their members, and so do hidden marks, reports and everything else;
 * the remaining messages, their threads and members are kept SEALED (no one can enter the
 * academy) and deleted by a `purge` at the earliest `retain_until` still held, again and again
 * until none is left.
 */

const KEPT = ["messages", "threads", "thread_members"] as const;

/** Delete messages past retention, then threads that no longer hold a message (and members). */
async function dropExpired({ em, uuid, now }: ErasureContext): Promise<number> {
  const m = await em.execute<{ affectedRows?: number }>(
    `DELETE FROM messages WHERE tenant_id = ?::uuid AND retain_until <= ?`,
    [uuid, now],
    "run",
  );
  const t = await em.execute<{ n: number }[]>(
    `WITH gone AS (DELETE FROM threads t WHERE t.tenant_id = ?::uuid
                     AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.thread_id = t.id) RETURNING id)
     , mem AS (DELETE FROM thread_members WHERE thread_id IN (SELECT id FROM gone))
     SELECT count(*)::int AS n FROM gone`,
    [uuid],
  );
  return (m.affectedRows ?? 0) + (t[0]?.n ?? 0);
}

async function nextRetention({ em, uuid }: ErasureContext): Promise<Date | null> {
  const r = await em.execute<{ at: Date | null }[]>(
    `SELECT min(retain_until) AS at FROM messages WHERE tenant_id = ?::uuid`,
    [uuid],
  );
  return r[0]?.at ? new Date(r[0].at) : null;
}

export const messagingErasurePlan: ErasurePlan = {
  service: "messaging",
  getOrm,
  keep: KEPT,
  prepare: dropExpired,
  keptUntil: nextRetention,
  purge: async (ctx) => ({ deleted: await dropExpired(ctx), keptUntil: await nextRetention(ctx) }),
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "messaging-tenant-erasure", {
  handler: tenantErasureHandler(messagingErasurePlan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
