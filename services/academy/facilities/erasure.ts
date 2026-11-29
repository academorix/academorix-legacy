import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * facilities' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — venues, resources and their settings are operational data; the venue
 * recorder's codes, recorders, cameras, leases and recording facts go too, and so do its global
 * `recorder_keys` rows (hashes and ids keyed by the academy; the recordings' files are the files
 * service's own erasure). `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes
 * zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "facilities",
    await getOrm(),
    msg,
    { globalTables: { recorder_keys: "tenant_id" } },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "facilities-tenant-erasure",
  { handler: onTenantErasure },
);
