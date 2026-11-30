import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * identity's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * tenant-owned links — memberships and academy API keys — and the tenant-keyed rows in the
 * global sign-in tables (custom-host codes, console handoffs, desktop sign-in codes). The Figentra ID itself survives
 * (persons, users, sessions, factors: global by design — the person may belong to other
 * academies); only the link to the erased academy is removed. `requested` / `cancelled` change
 * nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "identity",
    await getOrm(),
    msg,
    {
      globalTables: {
        custom_host_codes: "tenant_id",
        console_handoff_tokens: "tenant_id",
        desktop_sign_in_codes: "tenant_id",
      },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "identity-tenant-erasure", {
  handler: onTenantErasure,
});
