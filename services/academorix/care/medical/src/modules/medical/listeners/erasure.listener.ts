import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * medical's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * whole medical record of the erased academy — card, profile, clinical notes, injuries and
 * clearances are special-category data kept only while the academy exists to hold them (the
 * append-only clearances trigger admits the erasure path, migrations 4_erasure). The clinical
 * restrictive policies need `app.medical_clinical` for the transaction. `requested` /
 * `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "medical",
    await getOrm(),
    msg,
    {
      restrictedSettings: ["app.medical_clinical"],
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "medical-tenant-erasure", {
  handler: onTenantErasure,
});
