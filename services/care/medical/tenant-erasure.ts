import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import { tenantErasureHandler } from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and this service erases its own rows of it
 * (services/lib/tenant-erasure.ts: re-checked with tenancy first, RLS stays on, reported back).
 * Every medical record (card, profile, clinical notes, clearances, injuries — special
 * category) is deleted; clinical notes sit behind a RESTRICTIVE policy, so the erasure sets
 * `app.medical_clinical` for its own transaction only.
 */
export const _tenantErasure = new Subscription(tenantErasureRequested, "medical-tenant-erasure", {
  handler: tenantErasureHandler({ service: "medical", getOrm, restrictedSettings: ["app.medical_clinical"] }, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
