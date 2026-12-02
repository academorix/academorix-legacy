import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, TOMBSTONE_UUID, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * payroll's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md),
 * the same rules finance applied to these two tables before the carve (ACA-2800). On `due`:
 *
 *   ANONYMISED (statutory payroll records: amounts, dates and tax kept, personal fields removed):
 *   pay_runs (the payslip JSON is the employee's own statutory record: staff references on the run
 *   itself are tombstoned, the payslips stay) and pay_profiles (bank details + MOL id cleared, the
 *   name replaced).
 *
 *   HARD-DELETED: the rest (the copy record, the idempotency rows, the staged postings and audit
 *   events).
 *
 * The ledger itself lives in commerce (its own handler retains it). `requested` / `cancelled`
 * change nothing. Idempotent: a redelivery deletes / updates zero rows.
 */
export const ANONYMISED_TABLES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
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
    "payroll",
    await getOrm(),
    msg,
    {
      anonymise: ANONYMISED_TABLES,
      globalTables: { known_tenants: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "payroll-tenant-erasure", {
  handler: onTenantErasure,
});
