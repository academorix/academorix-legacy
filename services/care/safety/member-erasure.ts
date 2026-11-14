import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { accountErased, type AccountErasedV1 } from "../../platform/identity/events";
import { knownTenants } from "./internal";
import { getOrm } from "./orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), in every academy:
 *   CLEARED  `directory.name` → identity's "Deleted user"; `athletes.athlete_user_id` (the
 *            athlete's own login mirror: people's sync keeps a stored login on a null, so the
 *            unlink needs this handler); on the pickup rows that ARE the erased guardian
 *            (`is_guardian` + `guardian_user_id`): their name and phone.
 *   KEPT     everything the academy's safety record holds: pickup people and emergency contacts
 *            a guardian entered about OTHER people, the gate log, timeline, consents, access log,
 *            incidents, safeguarding cases (ids only: who raised / read is the anonymised user),
 *            credentials, and the DSL rota / staff names (see the report: a decision).
 * Idempotent: a redelivery changes nothing.
 */
export const ERASED_NAME = "Deleted user";

export async function onAccountErased(msg: AccountErasedV1): Promise<{ rows: number }> {
  if (msg.version !== 1) return { rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  let rows = 0;
  for (const tenantID of await knownTenants()) {
    try {
      rows += await withTenant(orm, { tenantID }, async (em) => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string, params: unknown[]): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              params,
            )
          )[0]?.n ?? 0;
        return (
          (await n(
            `UPDATE directory SET name = ?, updated_at = now()
              WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND name <> ?`,
            [ERASED_NAME, t, u, ERASED_NAME],
          )) +
          (await n(
            `UPDATE athletes SET athlete_user_id = NULL, updated_at = now()
              WHERE tenant_id = ?::uuid AND athlete_user_id = ?::uuid`,
            [t, u],
          )) +
          (await n(
            `UPDATE pickup_authorisations SET name = ?, phone = NULL
              WHERE tenant_id = ?::uuid AND guardian_user_id = ?::uuid AND is_guardian
                AND (name <> ? OR phone IS NOT NULL)`,
            [ERASED_NAME, t, u, ERASED_NAME],
          ))
        );
      });
    } catch (e) {
      logError("safety member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { rows };
}

export const _accountErased = new Subscription(accountErased, "safety-account-erased", {
  handler: async (msg) => {
    await onAccountErased(msg);
  },
});
