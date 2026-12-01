import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { info, warn } from "encore.dev/log";

import { reportErasureHandled } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * settings' part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * academy's values, history, secrets and data keys. `requested` / `cancelled` change nothing
 * here. Idempotent: a redelivery deletes zero rows. A person's own `user_values` survive (they
 * belong to the person, not the academy).
 */

export const ERASED_TABLES = [
  "scope_values",
  "value_history",
  "secret_values",
  "tenant_data_keys",
] as const;

export async function onTenantErasure(msg: TenantErasureRequestedV1): Promise<void> {
  if (msg.version !== 1) {
    warn("tenant-erasure: unknown version, skipped", { version: msg.version });
    return;
  }
  if (msg.kind !== "due") return;
  const tenantUuid = fromPublicId("tenant", msg.tenantId);
  const counts = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    // Transaction-local: lets value_history's append-only trigger pass this tenant's DELETE.
    await em.execute(`SELECT set_config('app.erasing', 'on', true)`);
    const out: Record<string, number> = {};
    for (const t of ERASED_TABLES) {
      // Explicit predicate too: a superuser connection skips RLS (see isolation.test.ts).
      const rows = await em.execute<{ n: number }[]>(
        `WITH d AS (DELETE FROM ${t} WHERE tenant_id = ?::uuid RETURNING 1)
         SELECT count(*)::int AS n FROM d`,
        [tenantUuid],
      );
      out[t] = rows[0]?.n ?? 0;
    }
    return out;
  });
  info("tenant-erasure: settings erased", { tenantId: msg.tenantId, ...counts });
  await reportErasureHandled((m) => tenantErasureHandled.publish(m), "settings", msg.tenantId, {
    deleted: Object.values(counts).reduce((a, b) => a + b, 0),
    anonymised: 0,
    retained: [],
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "settings-tenant-erasure", {
  handler: onTenantErasure,
});
