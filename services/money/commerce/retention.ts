import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "../../lib/errors";
import { periodEnded, purgeTenantTables, total } from "../../lib/retention-sweep";
import { ANONYMISED_TABLES, RETAINED_TABLES } from "./erasure";
import { getOrm } from "./orm";

/*
 * commerce's carve-out retention sweep (docs/policies/tenant-erasure.md). Erasure kept the
 * ledger (ledger_entries / credit_allocations / ledger_transactions), the signed tax documents
 * (zatca_submissions) and the anonymised financial records (invoices, orders, refunds ...)
 * for retention.financial.years (10 minimum, after the VAT period). Once an academy's period
 * has ended this daily sweep deletes them: only for an `erasing` / `erased` academy, inside
 * withTenant with an explicit tenant_id predicate and the ledger triggers' `app.retention_purge`
 * flag (migration 31). Counts only are logged. Idempotent.
 *
 * The period is counted from when erasure began: nothing is written to a record after the
 * academy turns read-only, so every record is kept at least as long as its own period needs.
 */
export const LEDGER_TABLES = [
  "ledger_entries",
  "credit_allocations",
  "ledger_transactions",
] as const;

/** Ledger first (children before parents), then the tax documents, then the anonymised records. */
export const RETENTION_TABLES: readonly string[] = [
  ...LEDGER_TABLES,
  ...RETAINED_TABLES.filter((t) => !(LEDGER_TABLES as readonly string[]).includes(t)),
  ...Object.keys(ANONYMISED_TABLES),
];

export const retentionSweep = api(
  { expose: false, method: "POST", path: "/internal/commerce/retention/sweep" },
  async (): Promise<{ purged: number; academies: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const { targets } = await tenancy.retentionTargets();
      let purged = 0;
      let academies = 0;
      for (const t of targets) {
        if (!periodEnded(t, t.financialYears, now)) continue;
        const r = await purgeTenantTables(orm, t.tenantId, RETENTION_TABLES, {
          flag: "app.retention_purge",
        });
        const n = total(r.deleted);
        if (r.blocked.length > 0)
          warn("retention: commerce tables still blocked", {
            tenantId: t.tenantId,
            blocked: r.blocked,
          });
        if (n > 0) {
          academies++;
          purged += n;
          info("retention: commerce financial records purged", {
            tenantId: t.tenantId,
            years: t.financialYears,
            deleted: n,
          });
        }
      }
      return { purged, academies };
    }),
);

export const _retentionSweep = new CronJob("commerce-retention-sweep", {
  title: "Purge an erased academy's ledger and financial records once retention.financial.years ends",
  every: "24h",
  endpoint: retentionSweep,
});
