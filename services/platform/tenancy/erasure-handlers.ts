import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "./events";
import { getOrm } from "./orm";

/*
 * tenancy's own part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * the academy's tenant-owned tables — the scope tree, structure (teams, seasons, staff
 * directory, assignments, transfers), scope settings, plans, subscriptions, custom domains and
 * sample records, staff official photos — and the global routing row in custom_domain_index and
 * the academy's staff-photo purge schedule row.
 *
 * RETAINED: `business_entities` (account-shared statutory issuer data — its legal name and tax
 * numbers sit on the invoices commerce keeps) and the global registry rows themselves
 * (`tenants`, `accounts`, `account_members`): the academy stays `erasing` until a later slice
 * flips it to `erased` once every service has reported. `requested` / `cancelled` change
 * nothing. Idempotent: a redelivery deletes zero rows.
 */
export const RETAINED_TABLES = ["business_entities"] as const;

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "tenancy",
    await getOrm(),
    msg,
    {
      retained: RETAINED_TABLES,
      globalTables: { custom_domain_index: "tenant_id", staff_photo_purge_schedule: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "tenancy-tenant-erasure", {
  handler: onTenantErasure,
});
