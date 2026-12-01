import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * assistant's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — chats, drafts and runs are operational / personal data.
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "assistant",
    await getOrm(),
    msg,
    {
      // assistant_channel_routes: global by design (ACA-2718), the academy's chat routes go with it.
      globalTables: { known_tenants: "tenant_id", assistant_channel_routes: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "assistant-tenant-erasure", {
  handler: onTenantErasure,
});
