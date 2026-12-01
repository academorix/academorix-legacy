import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * development's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — player cards, assessments, goals, notes, pathways, scouting and
 * shares are personal data with no carve-out. `requested` / `cancelled` change nothing.
 * Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "development",
    await getOrm(),
    msg,
    {
      globalTables: { known_tenants: "tenant_id", share_tokens: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "development-tenant-erasure",
  { handler: onTenantErasure },
);
