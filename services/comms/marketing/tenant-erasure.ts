import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import { tenantErasureHandler } from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and this service erases its own rows of it
 * (services/lib/tenant-erasure.ts: re-checked with tenancy first, RLS stays on, reported back).
 * Campaigns, sends, automations, leads and the consent ledger go (migration 5).
 */
export const _tenantErasure = new Subscription(tenantErasureRequested, "marketing-tenant-erasure", {
  handler: tenantErasureHandler({ service: "marketing", getOrm }, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
