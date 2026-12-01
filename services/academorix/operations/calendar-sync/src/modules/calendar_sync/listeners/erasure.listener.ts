import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * calendar-sync's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`,
 * hard-delete every tenant-owned table — calendar connections, provider state and user ↔ staff
 * links are operational data, as are its rows in the global OAuth-state and push-channel
 * routing tables. `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes
 * zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "calendar-sync",
    await getOrm(),
    msg,
    {
      globalTables: { calendar_oauth_states: "tenant_id", calendar_channels: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "calendar-sync-tenant-erasure",
  { handler: onTenantErasure },
);
