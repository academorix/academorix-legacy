import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { purgeTenantTables, total } from "../../../../../../lib/retention-sweep";
import { parseVatPeriod, vatRetentionCutoff } from "../../../../../../lib/vat-period";
import { ANONYMISED_TABLES } from "../listeners/erasure";
import { getOrm } from "../../../database/orm";

/*
 * finance's carve-out retention sweep (docs/policies/tenant-erasure.md, owner decision P-7).
 * Erasure kept the anonymised statutory records (expenses, pay runs and their payslips, pay
 * profiles). Each is purged retention.financial.years (5 minimum) after the END of the VAT period
 * it belongs to: the period of its own date (`RECORD_DATE`: expense incurred, pay run period end),
 * UAE calendar quarters unless the academy's `tax.vat.period` says monthly (snapshotted by
 * tenancy); not counted from when erasure began. Only for an `erasing` / `erased` academy, inside
 * withTenant with an explicit tenant_id predicate. Counts only are logged. Idempotent. The ledger
 * is commerce's own sweep.
 */
export const RETENTION_TABLES: readonly string[] = Object.keys(ANONYMISED_TABLES);

/** The date a record's VAT period is taken from, as a SQL filter with one `?` (the cutoff). */
export const RECORD_DATE: Readonly<Record<string, string>> = {
  expenses: "incurred_on < ?::timestamptz::date",
  pay_runs: "period_end < ?::timestamptz::date",
  pay_profiles: "COALESCE(ends_on, updated_at::date) < ?::timestamptz::date",
};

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
        const kind = parseVatPeriod(t.vatPeriod);
        const cutoff = vatRetentionCutoff(now, t.financialYears, kind);
        const r = await purgeTenantTables(orm, t.tenantId, RETENTION_TABLES, {
          where: RECORD_DATE,
          cutoff,
        });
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
            vatPeriod: kind,
            deleted: n,
          });
        }
      }
      return { purged, academies };
    }),
);

export const _retentionSweep = new CronJob("finance-retention-sweep", {
  title:
    "Purge an erased academy's payroll and expense records once retention.financial.years have passed since the end of each record's VAT period",
  every: "24h",
  endpoint: retentionSweep,
});
