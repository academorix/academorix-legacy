import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * calendar-sync's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`,
 * hard-delete every tenant-owned table — calendar connections, provider state and user ↔ staff
 * links are operational data. `requested` / `cancelled` change nothing. Idempotent: a
 * redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure("calendar-sync", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "calendar-sync-tenant-erasure",
  { handler: onTenantErasure },
);
