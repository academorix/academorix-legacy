import { fromPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * safety's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * operational / personal tables — the athlete read model, directory, pickup people + events,
 * the timeline, consents, the access log, incidents, credentials and emergency roll-calls (the
 * append-only triggers admit the erasure path, migrations 2_erasure). The carve-out:
 * `safeguarding_cases` stays SEALED (retained here) until its own retention — the child turns
 * 25 or 7 years after the case closes, whichever is later (retention.safeguarding.yearsAfterClose);
 * the daily sweep in retention.ts purges it then. Before the athlete rows go, each sealed case
 * keeps the child's date of birth (the "25th birthday" half of the rule needs it).
 * `requested` / `cancelled` change nothing. Idempotent: a redelivery deletes and copies zero rows.
 */
export const RETAINED_TABLES = ["safeguarding_cases"] as const;

/** Copy each sealed case's child date of birth onto the case (only where not yet copied). */
export async function sealCaseBirthDates(orm: MikroORM, tenantId: string): Promise<number> {
  const uuid = fromPublicId("tenant", tenantId);
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(`SELECT set_config('app.safeguarding', 'on', true)`);
    const r = await em.execute<{ affectedRows?: number }>(
      `UPDATE safeguarding_cases c SET athlete_date_of_birth = a.date_of_birth
         FROM athletes a
        WHERE c.tenant_id = ?::uuid AND a.tenant_id = c.tenant_id AND a.id = c.athlete_id
          AND c.athlete_date_of_birth IS NULL`,
      [uuid],
      "run",
    );
    return r.affectedRows ?? 0;
  });
}

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  const orm = await getOrm();
  if (msg.version === 1 && msg.kind === "due") await sealCaseBirthDates(orm, msg.tenantId);
  return handleTenantErasure((m) => tenantErasureHandled.publish(m), "safety", orm, msg, {
    retained: RETAINED_TABLES,
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "safety-tenant-erasure", {
  handler: onTenantErasure,
});
