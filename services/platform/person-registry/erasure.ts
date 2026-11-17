// Academorix file contract:
// Purpose: erasure, part of this unit.
// Boundary: what erasure declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId, withGlobal } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { info, warn } from "encore.dev/log";

import { reportErasureHandled } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * person-registry's part of tenant erasure (docs/policies/tenant-erasure.md): the registry is
 * deliberately OUTSIDE every tenant (no RLS; ids + hashes only), so the erasure path is three
 * explicit deletes on the erased academy's keys: its home `persons` rows (the academy holding
 * the record is gone), the `link_requests` it raised, and its `lookup_log` reads. A person
 * whose record lives in ANOTHER academy is untouched — the Figentra ID survives; only the link
 * to the erased academy is removed. Idempotent: a redelivery deletes zero rows. Counts only are
 * logged, never a person id.
 */
export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  if (msg.version !== 1) {
    warn("tenant-erasure: unknown version, skipped", { service: "person-registry" });
    return;
  }
  if (msg.kind !== "due") return;
  const uuid = fromPublicId("tenant", msg.tenantId);
  const counts = await withGlobal(await getOrm(), async (em) => {
    const out: Record<string, number> = {};
    for (const [table, column] of [
      ["persons", "home_tenant_id"],
      ["link_requests", "requester_tenant_id"],
      ["lookup_log", "tenant_id"],
    ] as const) {
      const r = await em.execute<{ affectedRows?: number }>(
        `DELETE FROM ${table} WHERE ${column} = ?::uuid`,
        [uuid],
        "run",
      );
      out[table] = r.affectedRows ?? 0;
    }
    return out;
  });
  info("tenant-erasure: person-registry links removed", { tenantId: msg.tenantId, ...counts });
  await reportErasureHandled(
    (m) => tenantErasureHandled.publish(m),
    "person-registry",
    msg.tenantId,
    {
      deleted: Object.values(counts).reduce((a, b) => a + b, 0),
      anonymised: 0,
      retained: [],
    },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "person-registry-tenant-erasure",
  { handler: onTenantErasure },
);
