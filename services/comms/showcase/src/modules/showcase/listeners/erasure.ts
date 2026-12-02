import { Subscription } from "encore.dev/pubsub";

import {
  handleTenantErasure,
  type TenantErasureResult,
} from "../../../../../../platform/service-kit/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * showcase's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md, requirement 9.5): on `due`,
 * hard-delete every tenant-owned table (pieces, their pictures, render jobs, outputs, what each
 * output carries, open hand-offs). The rendered files are platform/files records and go with
 * files' own erasure of the academy. `requested` / `cancelled` change nothing. Idempotent.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "showcase",
    await getOrm(),
    msg,
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "showcase-tenant-erasure", {
  handler: onTenantErasure,
});
