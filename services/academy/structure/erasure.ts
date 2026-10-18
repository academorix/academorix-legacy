import { Subscription } from "encore.dev/pubsub";

import { eraseTenantData } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * structure's part of tenant erasure (docs/policies/tenant-erasure.md): regions, branches,
 * seasons and their settings are operational, so `due` hard-deletes the academy's rows in every
 * tenant-owned table.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  await eraseTenantData("structure", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "structure-tenant-erasure",
  { handler: onTenantErasure },
);
