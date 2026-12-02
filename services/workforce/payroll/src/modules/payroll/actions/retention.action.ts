import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "#lib/errors";
import { purgeTenantTables, total } from "#lib/retention-sweep";
import { parseVatPeriod, vatRetentionCutoff } from "#lib/vat-period";
import { ANONYMISED_TABLES } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * payroll's carve-out retention sweep (ACA-2800; moved from finance's, apps/academorix/docs/src/internal/policies/tenant-erasure.md,
 * owner decision P-7). Erasure kept the anonymised statutory records (pay runs and their
 * payslips, pay profiles). Each is purged retention.financial.years (5 minimum) after the END of
 * the VAT period it belongs to (pay run period end; a profile's end or last update), UAE calendar
 * quarters unless the academy's `tax.vat.period` says monthly (snapshotted by tenancy). Only for
 * an `erasing` / `erased` academy, inside withTenant with an explicit tenant_id predicate. Counts
 * only are logged. Idempotent. The ledger is commerce's own sweep.
 */
export const RETENTION_TABLES: readonly string[] = Object.keys(ANONYMISED_TABLES);

/** The date a record's VAT period is taken from, as a SQL filter with one `?` (the cutoff). */
export const RECORD_DATE: Readonly<Record<string, string>> = {
  pay_runs: "period_end < ?::timestamptz::date",
  pay_profiles: "COALESCE(ends_on, updated_at::date) < ?::timestamptz::date",
};

export const retentionSweep = api(
  { expose: false, method: "POST", path: "/internal/payroll/retention/sweep" },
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
          warn("retention: payroll tables still blocked", {
            tenantId: t.tenantId,
            blocked: r.blocked,
          });
        if (n > 0) {
          academies++;
          purged += n;
          info("retention: payroll records purged", {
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
