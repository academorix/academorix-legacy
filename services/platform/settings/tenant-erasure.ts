import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import { tenantErasureHandler } from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and this service erases its own rows of it
 * (services/lib/tenant-erasure.ts: re-checked with tenancy first, RLS stays on, reported back).
 * Every academy, node and per-member value, secret and history row of the academy goes. The
 * retention values were snapshotted by tenancy before `due` was published.
 */
export const _tenantErasure = new Subscription(tenantErasureRequested, "settings-tenant-erasure", {
  handler: tenantErasureHandler({ service: "settings", getOrm }, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
