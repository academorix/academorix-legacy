import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * documents' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — document slots, template versions and signatures are the academy's
 * files (their append-only triggers admit the erasure path, migrations 4_erasure). The file
 * bytes go with platform/files' own handler. `requested` / `cancelled` change nothing.
 * Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "documents",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "documents-tenant-erasure", {
  handler: onTenantErasure,
});
