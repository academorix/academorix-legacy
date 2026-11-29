import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { addYears, erasureStart } from "../../../../../../lib/retention-sweep";
import { getOrm } from "../../../database/orm";

/*
 * safety's carve-out retention sweep (docs/policies/tenant-erasure.md). Erasure kept
 * `safeguarding_cases` sealed (DSL-only restrictive policy). A case is purged when BOTH hold:
 *
 *   - it closed at least retention.safeguarding.yearsAfterClose ago (7 minimum), and
 *   - the child has turned 25 (the date of birth copied onto the case at erasure; unknown = this
 *     half is treated as met, the close-date half alone decides).
 *
 * That is "the child turns 25 or 7 years after the case closes, whichever is later". A case that
 * never closed is kept. The sweep runs daily, only for an `erasing` / `erased` academy, inside
 * withTenant with `app.safeguarding` on and an explicit tenant_id predicate. Counts only are
 * logged, never a reference or a name. Idempotent.
 */
export const CHILD_AGE_YEARS = 25;

export const retentionSweep = api(
  { expose: false, method: "POST", path: "/internal/safety/retention/sweep" },
  async (): Promise<{ purged: number; academies: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const { targets } = await tenancy.retentionTargets();
      let purged = 0;
      let academies = 0;
      for (const t of targets) {
        // Erasure must have begun (never a purge from a row that is not an erasing academy's).
        if (!erasureStart(t)) continue;
        const closedBefore = addYears(now, -t.safeguardingYears);
        const bornBefore = addYears(now, -CHILD_AGE_YEARS);
        const n = await withTenant(orm, { tenantID: t.tenantId }, async (em) => {
          await em.execute(`SELECT set_config('app.safeguarding', 'on', true)`);
          const r = await em.execute<{ affectedRows?: number }>(
            `DELETE FROM safeguarding_cases
              WHERE tenant_id = ?::uuid AND closed_at IS NOT NULL AND closed_at <= ?::timestamptz
                AND CASE WHEN athlete_date_of_birth ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                         THEN athlete_date_of_birth::date <= ?::date
                         ELSE true END`,
            [
              fromPublicId("tenant", t.tenantId),
              closedBefore.toISOString(),
              bornBefore.toISOString().slice(0, 10),
            ],
            "run",
          );
          return r.affectedRows ?? 0;
        });
        if (n > 0) {
          academies++;
          purged += n;
          info("retention: sealed safeguarding cases purged", {
            tenantId: t.tenantId,
            years: t.safeguardingYears,
            deleted: n,
          });
        }
      }
      return { purged, academies };
    }),
);

export const _retentionSweep = new CronJob("safety-retention-sweep", {
  title: "Purge sealed safeguarding cases once the child is 25 and retention.safeguarding ends",
  every: "24h",
  endpoint: retentionSweep,
});
