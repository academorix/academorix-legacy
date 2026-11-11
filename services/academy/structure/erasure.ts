import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * structure's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — the academy's structure and custom attributes are operational
 * data. `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "structure",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "structure-tenant-erasure", {
  handler: onTenantErasure,
});
