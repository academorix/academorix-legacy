import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * config's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * tenant-owned flag overrides. The platform tables (release policies, status, global / user
 * overrides and the append-only override history) are not an academy's data — they stay.
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure((m) => tenantErasureHandled.publish(m), "config", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "config-tenant-erasure", {
  handler: onTenantErasure,
});
