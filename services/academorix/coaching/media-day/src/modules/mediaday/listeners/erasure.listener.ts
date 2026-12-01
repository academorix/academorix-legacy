import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * mediaday's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete every
 * tenant-owned table (portrait jobs and their events). The reference photos, kit photos and
 * portraits are platform/files records and go with files' own erasure of the academy. `requested`
 * / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "mediaday",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "mediaday-tenant-erasure", {
  handler: onTenantErasure,
});
