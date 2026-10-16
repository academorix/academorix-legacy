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
 * period is over, tenancy publishes `due` and commerce erases its rows (lib/tenant-erasure.ts).
 *
 * Financial records are KEPT for the statutory period — the academy's
 * `privacy.retention.financialYears` (floor 10: Bahrain NBR since 2024; Saudi ZATCA is 6)
 * counted from the end of the year erasure started, which covers every VAT period of it — and
 * ANONYMISED first:
 *
 *   invoices, orders, refunds, credit grants  payer / athlete / staff ids → the nil id or null,
 *                                             free-text notes cleared, `athleteId` cleared on
 *                                             every line; numbers, dates, lines and amounts stay
 *   ledger                                    accounts naming a person (`wallet:usr_…`,
 *                                             `receivable:usr_…`) → a stable pseudonym per
 *                                             account (balances still add up), memo → the
 *                                             posting kind, actor cleared (migration 10 lets the
 *                                             erasure rewrite only these columns)
 *   credit / debit notes, ZATCA submissions   kept as issued: the signed document is the
 *                                             statutory record and must not change
 *
 * Everything else — memberships, payment methods, Stripe customers, walk-in payers, carts,
 * discounts, disputes, cases, dunning, Connect accounts, ZATCA credentials, settings — is
 * deleted. A `purge` at the end of the period deletes the kept rows.
 */

export const FINANCIAL_TABLES = [
  "invoices",
  "orders",
  "refunds",
  "credit_notes",
  "debit_notes",
  "credit_grants",
  "ledger_transactions",
  "ledger_entries",
  "credit_allocations",
  "zatca_submissions",
] as const;

const NIL = "00000000-0000-0000-0000-000000000000";

/** A line array with every `athleteId` cleared, order kept. */
const linesWithoutAthlete = (column: string) => `(
  SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_exists(l, 'athleteId') THEN jsonb_set(l, '{athleteId}', 'null'::jsonb) ELSE l END
                            ORDER BY o), '[]'::jsonb)
    FROM jsonb_array_elements(${column}) WITH ORDINALITY AS x(l, o))`;

/** `wallet:usr_…` → `wallet:anon_<16 hex>`, stable per (academy, account). */
export const PSEUDONYM_SQL = `split_part(account, ':', 1) || ':anon_' || substr(md5(tenant_id::text || account), 1, 16)`;

async function anonymise({ em, uuid }: ErasureContext): Promise<number> {
  const statements: [string, unknown[]][] = [
    [
      `UPDATE invoices SET payer_user_id = ?::uuid, athlete_id = NULL, notes = NULL,
              lines = ${linesWithoutAthlete("lines")}
        WHERE tenant_id = ?::uuid AND (payer_user_id <> ?::uuid OR athlete_id IS NOT NULL OR notes IS NOT NULL)`,
      [NIL, uuid, NIL],
    ],
    [
      `UPDATE orders SET payer_user_id = ?::uuid, created_by = ?::uuid, promo_code = NULL,
              history = '[]'::jsonb, lines = ${linesWithoutAthlete("lines")}
        WHERE tenant_id = ?::uuid AND (payer_user_id <> ?::uuid OR created_by <> ?::uuid)`,
      [NIL, NIL, uuid, NIL, NIL],
    ],
    [
      `UPDATE refunds SET payer_user_id = ?::uuid, requested_by_user_id = NULL,
              decided_by_user_id = NULL, note = '', decision_note = NULL
        WHERE tenant_id = ?::uuid AND (payer_user_id <> ?::uuid OR requested_by_user_id IS NOT NULL
              OR decided_by_user_id IS NOT NULL OR note <> '' OR decision_note IS NOT NULL)`,
      [NIL, uuid, NIL],
    ],
    [
      `UPDATE credit_grants SET payer_user_id = ?::uuid, granted_by = NULL, reason = ''
        WHERE tenant_id = ?::uuid AND (payer_user_id <> ?::uuid OR granted_by IS NOT NULL OR reason <> '')`,
      [NIL, uuid, NIL],
    ],
    [
      `UPDATE ledger_transactions SET memo = kind, actor_user_id = NULL
        WHERE tenant_id = ?::uuid AND (memo <> kind OR actor_user_id IS NOT NULL)`,
      [uuid],
    ],
    [
      `UPDATE ledger_entries SET account = ${PSEUDONYM_SQL}
        WHERE tenant_id = ?::uuid AND account ~ ':(usr|ath|per|stf)_'`,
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

export const commerceErasurePlan: ErasurePlan = {
  service: "commerce",
  getOrm,
  keep: FINANCIAL_TABLES,
  prepare: anonymise,
  keptUntil: keptForFinancial(FINANCIAL_TABLES),
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "commerce-tenant-erasure", {
  handler: tenantErasureHandler(commerceErasurePlan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
