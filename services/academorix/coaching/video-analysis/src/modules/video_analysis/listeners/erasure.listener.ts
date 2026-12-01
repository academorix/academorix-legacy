import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * video-analysis' part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md; video DPIA section 8:
 * "closing an academy removes all of its video and video data"): on `due`, hard-delete every
 * tenant-owned table — matches, jobs, track identities (athlete links, shirt numbers), events,
 * per-player metrics, skills challenges and attempts (scores per athlete) — and the academy's row
 * in the global `known_tenants`, so the retention crons stop visiting it. The raw video and clip
 * objects are files' part (its own handler removes them from the `files` rows). `requested` /
 * `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "video-analysis",
    await getOrm(),
    msg,
    { globalTables: { known_tenants: "tenant_id" } },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "video-analysis-tenant-erasure",
  { handler: onTenantErasure },
);
