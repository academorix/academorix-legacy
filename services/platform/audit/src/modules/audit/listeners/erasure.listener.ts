import { Subscription } from "encore.dev/pubsub";
import { info } from "encore.dev/log";

import { reportErasureHandled } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";

/*
 * audit's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): the audit log is the one
 * table here, and it is NOT erased with the academy — the policy keeps it for its own retention
 * (retention.audit.years; the purge is `retention.ts`, a daily cron). So `due` only reports
 * completion (nothing deleted, `audit_events` / `audit_heads` named as retained);
 * `requested` / `cancelled` change nothing. The log's rows become unreachable with the tenant
 * (every read is scoped by the caller's membership) long before that purge.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  if (msg.version !== 1 || msg.kind !== "due") return;
  info("tenant-erasure: audit log retained for its own retention", { tenantId: msg.tenantId });
  await reportErasureHandled((m) => tenantErasureHandled.publish(m), "audit", msg.tenantId, {
    deleted: 0,
    anonymised: 0,
    retained: ["audit_events", "audit_heads"],
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "audit-tenant-erasure", {
  handler: onTenantErasure,
});
