import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * people's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — athletes, guardians, households, leads and the append-only status
 * / activity histories (their triggers admit the erasure path, migrations 9_erasure). All of it
 * is personal data with no carve-out. `requested` / `cancelled` change nothing. Idempotent: a
 * redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure("people", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "people-tenant-erasure", {
  handler: onTenantErasure,
});
