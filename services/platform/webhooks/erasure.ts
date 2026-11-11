import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * webhooks' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — endpoint configs and delivery records are operational data.
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "webhooks",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "webhooks-tenant-erasure", {
  handler: onTenantErasure,
});
