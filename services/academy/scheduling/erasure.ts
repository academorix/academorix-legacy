import { Subscription } from "encore.dev/pubsub";

import { eraseTenantData } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * scheduling's part of tenant erasure (docs/policies/tenant-erasure.md): teams, rosters,
 * events, RSVPs, feeds and bookings are operational and personal, so `due` hard-deletes the
 * academy's rows in every tenant-owned table.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  await eraseTenantData("scheduling", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "scheduling-tenant-erasure",
  { handler: onTenantErasure },
);
