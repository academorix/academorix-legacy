import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { addYears, erasureStart } from "../../../../../../lib/retention-sweep";
import { getOrm } from "../../../database/orm";

/*
 * audit's retention sweep (docs/policies/tenant-erasure.md). The audit log is not erased with
 * the academy: it is kept for retention.audit.years (7 minimum) and purged here, daily, only
 * for an `erasing` / `erased` academy (a live academy's log is never touched).
 *
 * The log is a hash chain, so the purge works with it: only the OLDEST contiguous prefix is
 * removed — every event up to the one before the first event still inside its period — and the
 * head records where the purge ended (`anchor_seq`, `anchor_hash`, migration 2). Verification
 * starts from that anchor (chain.ts), so the remaining chain still verifies link by link and a
 * missing middle or tail is still caught. The head row is locked FOR UPDATE, like an append, so
 * a purge and a seal never interleave. The DELETE is admitted by the append-only trigger only
 * with the transaction-local `app.audit_purge` flag for this one tenant. Counts only are logged.
 * Idempotent: a second run finds nothing older to remove.
 */
export async function purgeAuditPrefix(
  orm: Awaited<ReturnType<typeof getOrm>>,
  tenantId: string,
  cutoff: Date,
): Promise<number> {
  const uuid = fromPublicId("tenant", tenantId);
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(`SELECT set_config('app.audit_purge', 'on', true)`);
    const [head] = await em.execute<{ seq: string; anchor_seq: string }[]>(
      `SELECT seq, anchor_seq FROM audit_heads WHERE tenant_id = ?::uuid FOR UPDATE`,
      [uuid],
    );
    if (!head) return 0;
    const [keep] = await em.execute<{ first_keep: string | null }[]>(
      `SELECT min(seq) AS first_keep FROM audit_events
        WHERE tenant_id = ?::uuid AND occurred_at > ?::timestamptz`,
      [uuid, cutoff.toISOString()],
    );
    // Everything before the first event still inside its period; the whole chain if none is.
    const through = keep?.first_keep ? Number(keep.first_keep) - 1 : Number(head.seq);
    if (through <= Number(head.anchor_seq)) return 0;
    const [last] = await em.execute<{ hash: string }[]>(
      `SELECT hash FROM audit_events WHERE tenant_id = ?::uuid AND seq = ?`,
      [uuid, through],
    );
    if (!last) return 0; // a gap at the cut: leave it for verification to report, never guess
    const r = await em.execute<{ affectedRows?: number }>(
      `DELETE FROM audit_events WHERE tenant_id = ?::uuid AND seq <= ?`,
      [uuid, through],
      "run",
    );
    await em.execute(
      `UPDATE audit_heads
          SET anchor_seq = ?, anchor_hash = ?, verified_at = NULL, verified_ok = NULL,
              verified_count = NULL, broken_seq = NULL, broken_event_id = NULL,
              broken_reason = NULL
        WHERE tenant_id = ?::uuid`,
      [through, last.hash, uuid],
    );
    return r.affectedRows ?? 0;
  });
}

export const retentionSweep = api(
  { expose: false, method: "POST", path: "/internal/audit/retention/sweep" },
  async (): Promise<{ purged: number; academies: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const { targets } = await tenancy.retentionTargets();
      let purged = 0;
      let academies = 0;
      for (const t of targets) {
        if (!erasureStart(t)) continue;
        const n = await purgeAuditPrefix(orm, t.tenantId, addYears(now, -t.auditYears));
        if (n > 0) {
          academies++;
          purged += n;
          info("retention: audit events purged", {
            tenantId: t.tenantId,
            years: t.auditYears,
            deleted: n,
          });
        }
      }
      return { purged, academies };
    }),
);

export const _retentionSweep = new CronJob("audit-retention-sweep", {
  title: "Purge an erased academy's audit log once retention.audit.years ends",
  every: "24h",
  endpoint: retentionSweep,
});
