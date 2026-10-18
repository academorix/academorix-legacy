import { Subscription } from "encore.dev/pubsub";

import { eraseTenantData } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * calendar-sync's part of tenant erasure (docs/policies/tenant-erasure.md): connections (with
 * their stored provider tokens), pushed events, busy items and preferences are operational and
 * personal, so `due` hard-deletes the academy's rows in every tenant-owned table.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  await eraseTenantData("calendar-sync", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "calendar-sync-tenant-erasure",
  { handler: onTenantErasure },
);
