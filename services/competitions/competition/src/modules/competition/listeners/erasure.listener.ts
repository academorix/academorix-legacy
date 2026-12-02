// Academorix file contract:
// Purpose: competition's tenant-erasure listener, written by hand (the declaration's erasure mode is "hand": the global scoreboard_tokens rows go with the academy too).
// Boundary: what this listener declares; gen-service leaves a hand erasure alone.
// Runtime: node
// Governing contract: services/competitions/competition/src/service.declaration.ts (erasure: { mode: "hand" })
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";

import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * competition's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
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
