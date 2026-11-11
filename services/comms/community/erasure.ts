import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * community's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — posts and comments (their keep-guard admits the erasure path
 * whatever `retain_until` says), reactions, reports, the moderation trail, blocks, follows,
 * story views, rules acceptances, live sessions and the athlete facts. The photos themselves
 * are files' rows (purpose `community_media`) and go with files' own erasure handler; clips and
 * replays are deleted at the video provider when one exists (none does: ADR 0034).
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure("community", await getOrm(), msg, {
    globalTables: { known_tenants: "tenant_id" },
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "community-tenant-erasure", {
  handler: onTenantErasure,
});
