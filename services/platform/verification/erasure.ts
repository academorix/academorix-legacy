import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * verification's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`,
 * hard-delete every tenant-owned table — verification cases and the append-only reviews (their
 * trigger admits the erasure path, migration 4_erasure) are personal data. `requested` /
 * `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "verification",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "verification-tenant-erasure",
  { handler: onTenantErasure },
);
