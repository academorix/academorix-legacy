import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, TOMBSTONE_UUID, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * finance's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md). On `due`:
 *
 *   ANONYMISED (statutory payroll / expense records — amounts, dates and tax kept, personal
 *   fields removed): expenses (VAT records), pay_runs (the payslip JSON is the employee's own
 *   statutory record — staff references on the run itself are tombstoned, the payslips stay) and
 *   pay_profiles (bank details + MOL id cleared, the name replaced).
 *
 *   HARD-DELETED: the operational rest — budgets, recurring templates, the staff file
 *   (documents, experience, benefits, achievements), categories and vendors.
 *
 * The ledger itself lives in commerce (its own handler retains it). `requested` / `cancelled`
 * change nothing. Idempotent: a redelivery deletes / updates zero rows.
 */
export const ANONYMISED_TABLES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  expenses: {
    payee_user_id: null,
    submitted_by: TOMBSTONE_UUID,
    decided_by: null,
    paid_by: null,
    receipt: null,
    description: "",
    decision_note: null,
  },
  pay_runs: {
    prepared_by: TOMBSTONE_UUID,
    approved_by: null,
    exported_by: null,
    paid_by: null,
  },
  pay_profiles: {
    user_id: null,
    display_name: "Former staff member",
    bank: null,
    wps_person_id: null,
  },
};

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "finance",
    await getOrm(),
    msg,
    {
      anonymise: ANONYMISED_TABLES,
      globalTables: { known_tenants: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "finance-tenant-erasure", {
  handler: onTenantErasure,
});
