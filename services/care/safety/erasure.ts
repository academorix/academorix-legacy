import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * safety's part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, hard-delete the
 * operational / personal tables — the athlete read model, directory, pickup people + events,
 * the timeline, consents, the access log, incidents, credentials and emergency roll-calls (the
 * append-only triggers admit the erasure path, migrations 2_erasure). The carve-out:
 * `safeguarding_cases` stays SEALED (retained here) until its own retention — the child turns
 * 25 or 7 years after the case closes, whichever is later (retention.safeguarding.yearsAfterClose).
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export const RETAINED_TABLES = ["safeguarding_cases"] as const;

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure("safety", await getOrm(), msg, { retained: RETAINED_TABLES });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "safety-tenant-erasure", {
  handler: onTenantErasure,
});
