import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * marketing's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — the consent ledger, sends, campaigns, audiences, templates (+ their
 * append-only versions) and referrals are personal data (the append-only triggers admit the
 * erasure path, migration 10_erasure). `requested` / `cancelled` change nothing. Idempotent: a
 * redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "marketing",
    await getOrm(),
    msg,
    {
      globalTables: { known_tenants: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "marketing-tenant-erasure", {
  handler: onTenantErasure,
});
