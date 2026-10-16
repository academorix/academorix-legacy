import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import {
  tenantErasureHandler,
  type ErasureContext,
  type ErasurePlan,
} from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): the audit log is purged after its retention,
 * not at erasure. When an academy's grace period is over every event is KEPT (sealed: nobody can
 * enter the academy) with its chain head (so a late event still appends at the right sequence),
 * and each event is deleted by a `purge` once the latest of these dates has passed:
 *
 *   - the event's own `retainUntil` (its retention class: standard 3 y, financial 10 y,
 *     safeguarding 25 y, security 1 y, access log 3 y — migration 2 refuses any earlier delete);
 *   - `occurred_at` + the academy's `privacy.retention.auditYears` (floor 3);
 *   - for a `financial` event, `occurred_at` + the academy's `privacy.retention.financialYears`.
 *
 * tenancy re-sends `purge` at the earliest date still held, until no event is left.
 */

/** When an event may go, as SQL over `audit_events` (params: auditYears, financialYears). */
const PURGE_AT = `GREATEST(
    (event->>'retainUntil')::timestamptz,
    occurred_at + make_interval(years => ?::int),
    CASE WHEN event->>'retention' = 'financial'
         THEN occurred_at + make_interval(years => ?::int) END)`;

async function nextPurge({ em, uuid, retention }: ErasureContext): Promise<Date | null> {
  const r = await em.execute<{ at: Date | null }[]>(
    `SELECT min(${PURGE_AT}) AS at FROM audit_events WHERE tenant_id = ?::uuid`,
    [retention.auditYears, retention.financialYears, uuid],
  );
  return r[0]?.at ? new Date(r[0].at) : null;
}

export const auditErasurePlan: ErasurePlan = {
  service: "audit",
  getOrm,
  keep: ["audit_events", "audit_heads"],
  keptUntil: async (ctx) => {
    const at = await nextPurge(ctx);
    if (!at)
      await ctx.em.execute(`DELETE FROM audit_heads WHERE tenant_id = ?::uuid`, [ctx.uuid], "run");
    return at;
  },
  purge: async (ctx) => {
    const r = await ctx.em.execute<{ affectedRows?: number }>(
      `DELETE FROM audit_events WHERE tenant_id = ?::uuid AND ${PURGE_AT} <= ?`,
      [ctx.uuid, ctx.retention.auditYears, ctx.retention.financialYears, ctx.now],
      "run",
    );
    const keptUntil = await nextPurge(ctx);
    let deleted = r.affectedRows ?? 0;
    if (!keptUntil) {
      // The last event went: the chain head goes with it.
      const h = await ctx.em.execute<{ affectedRows?: number }>(
        `DELETE FROM audit_heads WHERE tenant_id = ?::uuid`,
        [ctx.uuid],
        "run",
      );
      deleted += h.affectedRows ?? 0;
    }
    return { deleted, keptUntil };
  },
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "audit-tenant-erasure", {
  handler: tenantErasureHandler(auditErasurePlan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
