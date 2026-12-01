import { fromPublicId, withGlobal } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * support's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * tenant-owned tables (support grants, tickets and their messages — free text) and clear the
 * erased academy's link in the global support tables: impersonation sessions / requests made in
 * the academy go with it; an account grant's `origin_tenant_id` is nulled (the account-scope
 * grant itself belongs to the person, who survives). The operator roster is platform data — it
 * stays. `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes zero rows.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  const result = await handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "support",
    await getOrm(),
    msg,
  );
  if (result === null) return null;
  const uuid = fromPublicId("tenant", msg.tenantId);
  await withGlobal(await getOrm(), async (em) => {
    for (const table of ["impersonation_sessions", "impersonation_requests"] as const) {
      const r = await em.execute<{ affectedRows?: number }>(
        `DELETE FROM ${table} WHERE tenant_id = ?::uuid`,
        [uuid],
        "run",
      );
      result.deleted[table] = (result.deleted[table] ?? 0) + (r.affectedRows ?? 0);
    }
    await em.execute(
      `UPDATE account_grants SET origin_tenant_id = NULL WHERE origin_tenant_id = ?::uuid`,
      [uuid],
      "run",
    );
  });
  return result;
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "support-tenant-erasure", {
  handler: onTenantErasure,
});
