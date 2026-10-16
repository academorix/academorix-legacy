import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import {
  keptForFinancial,
  tenantErasureHandler,
  type ErasureContext,
  type ErasurePlan,
} from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and finance erases its rows (lib/tenant-erasure.ts).
 *
 * Kept for the statutory period (the academy's `privacy.retention.financialYears`, floor 10,
 * from the end of the year erasure started) and ANONYMISED first:
 *
 *   expenses          staff payee / submitter / approver / payer ids cleared, decision notes
 *                     cleared; amounts, VAT, dates, vendor and the receipt reference stay (the
 *                     receipt file is financial evidence platform/files keeps for the same period)
 *   pay runs          preparer / approver / exporter / payer cleared, adjustments lose who
 *                     added them and their free-text label; payslip amounts stay (no names or
 *                     bank data are on a payslip)
 *   ledger postings   accounts naming a person pseudonymised exactly like commerce's ledger,
 *                     memo → the posting kind
 *   vendors, expense categories   company data the kept expenses point at
 *
 * Deleted: pay profiles (salary, IBAN, MOL id), the staff file (documents, experience,
 * benefits), recurring expenses, settings, counters, the register read model. A `purge` at the
 * end of the period deletes the kept rows.
 */

const KEPT = ["expenses", "pay_runs", "ledger_postings", "vendors", "expense_categories"] as const;
const NIL = "00000000-0000-0000-0000-000000000000";

async function anonymise({ em, uuid }: ErasureContext): Promise<number> {
  const statements: [string, unknown[]][] = [
    [
      `UPDATE expenses SET payee_user_id = NULL,
              payee_id = CASE WHEN payee_kind = 'staff' THEN 'anonymised' ELSE payee_id END,
              submitted_by = ?::uuid, decided_by = NULL, paid_by = NULL, decision_note = NULL
        WHERE tenant_id = ?::uuid AND (submitted_by <> ?::uuid OR payee_user_id IS NOT NULL
              OR decided_by IS NOT NULL OR paid_by IS NOT NULL OR decision_note IS NOT NULL
              OR (payee_kind = 'staff' AND payee_id <> 'anonymised'))`,
      [NIL, uuid, NIL],
    ],
    [
      `UPDATE pay_runs SET prepared_by = ?::uuid, approved_by = NULL, exported_by = NULL,
              paid_by = NULL,
              adjustments = (
                SELECT COALESCE(jsonb_agg(jsonb_set(a - 'addedBy', '{label}', to_jsonb(COALESCE(a->>'kind', '')))
                                          ORDER BY o), '[]'::jsonb)
                  FROM jsonb_array_elements(adjustments) WITH ORDINALITY AS x(a, o))
        WHERE tenant_id = ?::uuid AND (prepared_by <> ?::uuid OR approved_by IS NOT NULL
              OR exported_by IS NOT NULL OR paid_by IS NOT NULL OR adjustments <> '[]'::jsonb)`,
      [NIL, uuid, NIL],
    ],
    [
      `UPDATE ledger_postings p SET memo = p.kind,
              entries = (
                SELECT COALESCE(jsonb_agg(
                  CASE WHEN (e->>'account') ~ ':(usr|ath|per|stf)_'
                       THEN jsonb_set(e, '{account}', to_jsonb(
                              split_part(e->>'account', ':', 1) || ':anon_' ||
                              substr(md5(p.tenant_id::text || (e->>'account')), 1, 16)))
                       ELSE e END ORDER BY o), '[]'::jsonb)
                  FROM jsonb_array_elements(p.entries) WITH ORDINALITY AS x(e, o))
        WHERE p.tenant_id = ?::uuid`,
      [uuid],
    ],
  ];
  let n = 0;
  for (const [sql, params] of statements) {
    const r = await em.execute<{ affectedRows?: number }>(sql, params, "run");
    n += r.affectedRows ?? 0;
  }
  return n;
}

export const financeErasurePlan: ErasurePlan = {
  service: "finance",
  getOrm,
  keep: KEPT,
  prepare: anonymise,
  keptUntil: keptForFinancial(KEPT),
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "finance-tenant-erasure", {
  handler: tenantErasureHandler(financeErasurePlan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
