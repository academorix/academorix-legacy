import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * marketing's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — the consent ledger, sends, campaigns, audiences, templates (+ their
 * append-only versions) and referrals are personal data (the append-only triggers admit the
 * erasure path, migration 10_erasure). `requested` / `cancelled` change nothing. Idempotent: a
 * redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "marketing",
    await getOrm(),
    msg,
    {
      // site_connect_requests: global by design (a plugin has no academy yet) but holds tenant_id and
      // the approving member after a yes; the academy's rows go with it.
      globalTables: {
        known_tenants: "tenant_id",
        site_connect_requests: "tenant_id",
        site_schedule_due: "tenant_id",
        // the Meta connector's OAuth states (global: the public callback has no academy yet)
        meta_ad_oauth_states: "tenant_id",
      },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "marketing-tenant-erasure", {
  handler: onTenantErasure,
});
