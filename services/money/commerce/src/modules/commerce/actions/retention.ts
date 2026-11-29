import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { purgeTenantTables, total } from "../../../../../../lib/retention-sweep";
import { parseVatPeriod, vatRetentionCutoff } from "../../../../../../lib/vat-period";
import { ANONYMISED_TABLES, RETAINED_TABLES } from "../listeners/erasure";
import { getOrm } from "../../../database/orm";

/*
 * commerce's carve-out retention sweep (docs/policies/tenant-erasure.md, owner decision P-7).
 * Erasure kept the ledger (ledger_entries / credit_allocations / ledger_transactions), the signed
 * tax documents (zatca_submissions) and the anonymised financial records (invoices, orders,
 * refunds ...). Each record is purged retention.financial.years (5 minimum) after the END of the
 * VAT period it belongs to: the period its own date (`RECORD_DATE`) falls in, UAE calendar
 * quarters unless the academy's `tax.vat.period` says monthly (snapshotted by tenancy). It is
 * NOT counted from when erasure began, so one academy's old records go while its recent ones stay.
 * Only for an `erasing` / `erased` academy, inside withTenant with an explicit tenant_id predicate
 * and the ledger triggers' `app.retention_purge` flag (migration 31). Counts only are logged.
 * Idempotent. A record whose own children are still inside their period is blocked by its FK
 * and goes on a later day.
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

/**
 * The date a record's VAT period is taken from, as a SQL filter with one `?` (the cutoff from
 * `vatRetentionCutoff`). Ledger entries and credit allocations follow their transaction.
 */
const TXN_BEFORE = "SELECT id FROM ledger_transactions WHERE at < ?::timestamptz";
export const RECORD_DATE: Readonly<Record<string, string>> = {
  ledger_transactions: "at < ?::timestamptz",
  ledger_entries: `txn_id IN (${TXN_BEFORE})`,
  credit_allocations: `txn_id IN (${TXN_BEFORE})`,
  zatca_submissions: "created_at < ?::timestamptz",
  invoices: "issued_on < ?::timestamptz::date",
  orders: "created_at < ?::timestamptz",
  refunds: "requested_at < ?::timestamptz",
  returns: "requested_at < ?::timestamptz",
  disputes: "opened_at < ?::timestamptz",
  cases: "opened_at < ?::timestamptz",
  credit_grants: "granted_at < ?::timestamptz",
  payment_plans: "created_at < ?::timestamptz",
  payment_intents: "created_at < ?::timestamptz",
  discount_redemptions: "at < ?::timestamptz",
};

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
        const kind = parseVatPeriod(t.vatPeriod);
        const cutoff = vatRetentionCutoff(now, t.financialYears, kind);
        const r = await purgeTenantTables(orm, t.tenantId, RETENTION_TABLES, {
          flag: "app.retention_purge",
          where: RECORD_DATE,
          cutoff,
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
            vatPeriod: kind,
            deleted: n,
          });
        }
      }
      return { purged, academies };
    }),
);

export const _retentionSweep = new CronJob("commerce-retention-sweep", {
  title:
    "Purge an erased academy's ledger and financial records once retention.financial.years have passed since the end of each record's VAT period",
  every: "24h",
  endpoint: retentionSweep,
});
