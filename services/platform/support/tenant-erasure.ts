import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import { tenantErasureHandler, type ErasurePlan } from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and this service erases its own rows of it
 * (services/lib/tenant-erasure.ts: re-checked with tenancy first, RLS stays on, reported back).
 * Support grants and tickets of the academy go. The global (code-enforced) records of support
 * sessions inside the academy — `impersonation_sessions`, `impersonation_requests`: member and
 * operator names, paths served — go with it; the operator roster and account-level grants stay.
 */
const plan: ErasurePlan = {
  service: "support",
  getOrm,
  prepare: async ({ em, uuid }) => {
    const r = await em.execute<{ affectedRows?: number }>(
      "DELETE FROM impersonation_requests WHERE tenant_id = ?::uuid",
      [uuid],
      "run",
    );
    const s = await em.execute<{ affectedRows?: number }>(
      "DELETE FROM impersonation_sessions WHERE tenant_id = ?::uuid",
      [uuid],
      "run",
    );
    return (r.affectedRows ?? 0) + (s.affectedRows ?? 0);
  },
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "support-tenant-erasure", {
  handler: tenantErasureHandler(plan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
