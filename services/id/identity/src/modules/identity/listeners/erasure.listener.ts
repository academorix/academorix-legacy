import { fromPublicId } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { db } from "../../../database/database";
import { getOrm } from "../../../database/orm";

/*
 * identity's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete the
 * tenant-owned links — memberships and academy API keys — and the tenant-keyed rows in the
 * global sign-in tables (custom-host codes, console handoffs, desktop sign-in codes). The Figentra ID itself survives
 * (persons, users, sessions, factors: global by design — the person may belong to other
 * academies); only the link to the erased academy is removed. `requested` / `cancelled` change
 * nothing. Idempotent: a redelivery deletes zero rows.
 *
 * The outside assistants' OAuth grants for the academy go too (ACA-2755), with their codes and
 * tokens (ON DELETE CASCADE): `oauth_grants` is a global sign-in table keyed by the academy's
 * public id, which the shared global-table delete (a uuid match) can't reach.
 */
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  if (msg.version === 1 && msg.kind === "due") await eraseAcademyOauthGrants(msg.tenantId);
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "identity",
    await getOrm(),
    msg,
    {
      globalTables: {
        custom_host_codes: "tenant_id",
        console_handoff_tokens: "tenant_id",
        desktop_sign_in_codes: "tenant_id",
      },
    },
  );
}

/** Delete every OAuth grant of one academy (its public id, or its uuid form); the count. */
export async function eraseAcademyOauthGrants(tenantId: string): Promise<number> {
  const uuid = fromPublicId("tenant", tenantId);
  const row = await db.queryRow<{ n: number }>`
    WITH gone AS (
      DELETE FROM oauth_grants WHERE tenant_id = ${tenantId} OR tenant_id = ${uuid} RETURNING 1
    )
    SELECT count(*)::int AS n FROM gone`;
  return row?.n ?? 0;
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "identity-tenant-erasure", {
  handler: onTenantErasure,
});
