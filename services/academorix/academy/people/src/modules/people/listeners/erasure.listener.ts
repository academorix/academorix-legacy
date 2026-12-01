import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * people's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — athletes, guardians, households, leads and the append-only status
 * / activity histories (their triggers admit the erasure path, migration 10_erasure). All of it
 * is personal data with no carve-out. The academy's rows in the global (ids-only) sweep
 * schedule and invite inbox go too. `requested` / `cancelled` change nothing. Idempotent: a
 * redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "people",
    await getOrm(),
    msg,
    {
      globalTables: { sweep_schedule: "tenant_id", family_invite_inbox: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "people-tenant-erasure", {
  handler: onTenantErasure,
});
