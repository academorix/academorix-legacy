import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * wearables' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — Footbar connections (with their OAuth tokens), consents, session
 * data and the read model are personal data with no carve-out. `requested` / `cancelled` change
 * nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "wearables",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "wearables-tenant-erasure", {
  handler: onTenantErasure,
});
