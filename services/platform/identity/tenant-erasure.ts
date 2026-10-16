import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import { tenantErasureHandler } from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and this service erases its own rows of it
 * (services/lib/tenant-erasure.ts: re-checked with tenancy first, RLS stays on, reported back).
 * Memberships, invites, API keys and the academy's sign-in policy rows go; the people
 * themselves (Figentra ID: `user`, sessions, factors) are global and survive — only the tenant
 * link is removed (owner decision 2026-10-15).
 */
export const _tenantErasure = new Subscription(tenantErasureRequested, "identity-tenant-erasure", {
  handler: tenantErasureHandler({ service: "identity", getOrm }, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
