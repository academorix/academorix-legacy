import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * competition's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — competitions, fixtures and line-ups are operational data — and the
 * academy's rows in the global `scoreboard_tokens` (hash + ids only), so no public scoreboard link
 * of a closed academy resolves. `requested` / `cancelled` change nothing. Idempotent: a
 * redelivery deletes zero rows. Written by hand (`erasure: { mode: "hand" }`) for the global table.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "competition",
    await getOrm(),
    msg,
    { globalTables: { scoreboard_tokens: "tenant_id" } },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "competition-tenant-erasure",
  {
    handler: onTenantErasure,
  },
);
