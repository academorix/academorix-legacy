import { Subscription } from "encore.dev/pubsub";

import { eraseTenantData } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * people's part of tenant erasure (docs/policies/tenant-erasure.md): athletes, guardians,
 * enrolments, leads and trials are personal data, so `due` hard-deletes the academy's rows in
 * every tenant-owned table. The append-only histories (status changes, lead activity) let only
 * this path through (migrations/10_erasure.up.sql). Figentra ID persons live in identity and
 * survive.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  await eraseTenantData("people", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "people-tenant-erasure",
  { handler: onTenantErasure },
);
