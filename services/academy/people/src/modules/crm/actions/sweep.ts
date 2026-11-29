import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";

import { guard } from "../../../../../../lib/errors";
import { TransferRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { afterTransferCompleted, completeTransferIn } from "../../enrollment/actions/placements";
import { today } from "../../athletes/services/views";
import { Effects, sweepOffers } from "../functions/shared";

/*
 * The scheduled sweep. `sweep_schedule` (global: tenant ids + due times only) says which
 * tenants need a visit; writes that set a deadline or free a place mark their tenant due. For
 * each due tenant: expire lapsed offers and auto-offer every free place to the next in line,
 * then complete approved transfers whose effective date has come. The next visit is the
 * earliest open deadline (or an hourly re-check while anyone is waiting).
 */

const BATCH = 100;
const RECHECK_MS = 60 * 60_000;

async function sweepTenant(
  tenantId: string,
): Promise<{ offered: number; expired: number; completed: number }> {
  const orm = await getOrm();
  const fx = new Effects(tenantId, null);
  const r = await withTenant(orm, { tenantID: tenantId }, (em) => sweepOffers(em, fx, tenantId));
  await fx.run();

  let completed = 0;
  const due = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      TransferRow,
      { status: "approved", effectiveOn: { $lte: today() } },
      { filters: { scope: false } },
    ),
  );
  for (const t0 of due) {
    try {
      const { t, res } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const tInner = await em.findOneOrFail(
          TransferRow,
          { id: t0.id as never },
          { filters: { scope: false } },
        );
        const resInner = await completeTransferIn(em, tInner, {
          userId: null,
          name: "Transfer sweep",
        });
        return { t: tInner, res: resInner };
      });
      await afterTransferCompleted(tenantId, null, t, res, null);
      completed++;
    } catch (e) {
      warn("transfer auto-complete skipped", {
        transferId: t0.id,
        reason: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Next visit: the earliest open deadline, an hourly re-check while anyone waits, else none.
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const tenantUuid = fromPublicId("tenant", tenantId);
    const [next] = await em.execute<{ at: Date | null; waiting: number }[]>(
      `SELECT LEAST(
                (SELECT min(expires_at) FROM offers WHERE tenant_id = ?::uuid AND status = 'sent'),
                (SELECT min(effective_on)::timestamptz FROM transfers WHERE tenant_id = ?::uuid AND status = 'approved')
              ) AS at,
              (SELECT count(*)::int FROM waitlist_entries WHERE tenant_id = ?::uuid AND status = 'waiting') AS waiting`,
      [tenantUuid, tenantUuid, tenantUuid],
    );
    const recheck = next?.waiting ? new Date(Date.now() + RECHECK_MS) : null;
    const at = [next?.at ? new Date(next.at) : null, recheck]
      .filter((d): d is Date => !!d)
      .sort((x, y) => x.getTime() - y.getTime())[0];
    const uuid = fromPublicId("tenant", tenantId);
    if (at)
      await em.execute("UPDATE sweep_schedule SET due_at = ? WHERE tenant_id = ?", [
        at < new Date() ? new Date(Date.now() + 60_000) : at,
        uuid,
      ]);
    else await em.execute("DELETE FROM sweep_schedule WHERE tenant_id = ?", [uuid]);
  });
  return { offered: r.offered.length, expired: r.expired.length, completed };
}

/** Internal: visit every due tenant (the cron job's endpoint). */
export const sweep = api(
  { expose: false, method: "POST", path: "/internal/people/sweep" },
  async (): Promise<{ tenants: number; offered: number; expired: number; completed: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const due = await withGlobal(orm, (em) =>
        em.execute<{ tenant_id: string }[]>(
          "SELECT tenant_id FROM sweep_schedule WHERE due_at <= now() ORDER BY due_at LIMIT ?",
          [BATCH],
        ),
      );
      const out = { tenants: 0, offered: 0, expired: 0, completed: 0 };
      for (const row of due) {
        const tenantId = toPublicId("tenant", row.tenant_id);
        try {
          const r = await sweepTenant(tenantId);
          out.tenants++;
          out.offered += r.offered;
          out.expired += r.expired;
          out.completed += r.completed;
        } catch (e) {
          error("people sweep failed for a tenant", {
            tenantId,
            reason: e instanceof Error ? e.message : String(e),
          });
        }
      }
      return out;
    }),
);

export const _sweep = new CronJob("people-enrollment-sweep", {
  title: "Expire place offers, auto-offer freed places, complete due transfers",
  every: "5m",
  endpoint: sweep,
});
