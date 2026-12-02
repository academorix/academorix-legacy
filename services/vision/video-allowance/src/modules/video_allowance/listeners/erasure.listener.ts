import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * video-allowance's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md):
 * on `due`, hard-delete every tenant-owned table (packs, spends, the copy records, the Video
 * Analytics jobs and their notices, ACA-2797) and the academy's row in the global
 * `video_usage_tenants` index. Ids, counts and money only. `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "video-allowance",
    await getOrm(),
    msg,
    { globalTables: { video_usage_tenants: "tenant_id" } },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "video-allowance-tenant-erasure",
  { handler: onTenantErasure },
);
