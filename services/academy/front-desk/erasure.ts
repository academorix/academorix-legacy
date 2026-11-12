import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * front-desk's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — the till, passes, visitors and approvals are operational /
 * personal data. `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes
 * zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "front-desk",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "front-desk-tenant-erasure",
  { handler: onTenantErasure },
);
