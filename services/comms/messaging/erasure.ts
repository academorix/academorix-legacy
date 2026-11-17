// Academorix file contract:
// Purpose: erasure, part of this unit.
// Boundary: what erasure declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * messaging's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — threads, messages (their guard admits the erasure path whatever
 * `retain_until` says, migrations 5_erasure), edits, read marks and reports. Messages are
 * personal data; the live-academy retention (7 years a minor's thread, 2 otherwise) yields to
 * the academy's own erasure. `requested` / `cancelled` change nothing. Idempotent: a redelivery
 * deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "messaging",
    await getOrm(),
    msg,
    {
      globalTables: { known_tenants: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "messaging-tenant-erasure", {
  handler: onTenantErasure,
});
