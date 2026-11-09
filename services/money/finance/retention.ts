import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "../../lib/errors";
import { periodEnded, purgeTenantTables, total } from "../../lib/retention-sweep";
import { ANONYMISED_TABLES } from "./erasure";
import { getOrm } from "./orm";

/*
 * finance's carve-out retention sweep (docs/policies/tenant-erasure.md). Erasure kept the
 * anonymised statutory records (expenses, pay runs and their payslips, pay profiles) for
 * retention.financial.years (10 minimum). Once an academy's period has ended this daily sweep
 * deletes them: only for an `erasing` / `erased` academy, inside withTenant with an explicit
 * tenant_id predicate. Counts only are logged. Idempotent. The ledger is commerce's own sweep.
 */
export const RETENTION_TABLES: readonly string[] = Object.keys(ANONYMISED_TABLES);

export const retentionSweep = api(
  { expose: false, method: "POST", path: "/internal/finance/retention/sweep" },
  async (): Promise<{ purged: number; academies: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const { targets } = await tenancy.retentionTargets();
      let purged = 0;
      let academies = 0;
      for (const t of targets) {
        if (!periodEnded(t, t.financialYears, now)) continue;
        const r = await purgeTenantTables(orm, t.tenantId, RETENTION_TABLES);
        const n = total(r.deleted);
        if (r.blocked.length > 0)
          warn("retention: finance tables still blocked", {
            tenantId: t.tenantId,
            blocked: r.blocked,
          });
        if (n > 0) {
          academies++;
          purged += n;
          info("retention: finance records purged", {
            tenantId: t.tenantId,
            years: t.financialYears,
            deleted: n,
          });
        }
      }
      return { purged, academies };
    }),
);

export const _retentionSweep = new CronJob("finance-retention-sweep", {
  title: "Purge an erased academy's payroll and expense records once retention.financial.years ends",
  every: "24h",
  endpoint: retentionSweep,
});
