import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * iam's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete every
 * tenant-owned table — grants, grant versions, staff invites and the team-coach sync state are
 * the academy's access data. `requested` / `cancelled` change nothing. Idempotent: a redelivery
 * deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure((m) => tenantErasureHandled.publish(m), "iam", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "iam-tenant-erasure", {
  handler: onTenantErasure,
});
