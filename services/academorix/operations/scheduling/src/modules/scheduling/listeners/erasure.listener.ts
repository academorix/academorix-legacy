import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * scheduling's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — sessions, bookings, RSVPs and squads are operational / personal
 * data. Its calendar-feed tokens (global table) go too, so no feed URL outlives the academy.
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "scheduling",
    await getOrm(),
    msg,
    {
      globalTables: { feed_tokens: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "scheduling-tenant-erasure",
  { handler: onTenantErasure },
);
