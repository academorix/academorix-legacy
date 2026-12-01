import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * ai's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete every
 * tenant-owned table — settings and the usage metering (who called what) are personal /
 * operational data. `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes
 * zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure((m) => tenantErasureHandled.publish(m), "ai", await getOrm(), msg, {
    globalTables: { known_tenants: "tenant_id" },
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "ai-tenant-erasure", {
  handler: onTenantErasure,
});
