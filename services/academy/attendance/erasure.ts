import { Subscription } from "encore.dev/pubsub";

import { eraseTenantData } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * attendance's part of tenant erasure (docs/policies/tenant-erasure.md): registers, marks,
 * credentials, gates and the tap log are operational and personal, so `due` hard-deletes the
 * academy's rows in every tenant-owned table.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  await eraseTenantData("attendance", await getOrm(), msg);
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "attendance-tenant-erasure",
  { handler: onTenantErasure },
);
