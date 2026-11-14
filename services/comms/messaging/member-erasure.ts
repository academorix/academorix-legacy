import { toPublicId, fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { accountErased, type AccountErasedV1 } from "../../platform/identity/events";
import { getOrm } from "./orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8): their display name copy on
 * thread membership (`thread_members.name`) becomes identity's "Deleted user", in every academy.
 * The membership itself stays (the thread's history still shows who was in it), and so do the
 * messages: a body is safeguarding evidence with its own retention (7 years a minor's thread,
 * 2 otherwise) and `messages.sender_name` cannot change (`messages_guard` refuses an UPDATE).
 * Idempotent: a redelivery changes nothing.
 */
export const ERASED_NAME = "Deleted user";

export async function onAccountErased(msg: AccountErasedV1): Promise<{ rows: number }> {
  if (msg.version !== 1) return { rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every tenant for the erasure
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  let rows = 0;
  for (const t of tenants) {
    const tenantID = toPublicId("tenant", t.tenant_id);
    try {
      rows += await withTenant(orm, { tenantID }, async (em) => {
        const r = await em.execute<{ n: number }[]>(
          `WITH d AS (UPDATE thread_members SET name = ?
                       WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND name <> ?
                       RETURNING 1)
           SELECT count(*)::int AS n FROM d`,
          [ERASED_NAME, t.tenant_id, u, ERASED_NAME],
        );
        return r[0]?.n ?? 0;
      });
    } catch (e) {
      logError("messaging member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { rows };
}

export const _accountErased = new Subscription(accountErased, "messaging-account-erased", {
  handler: async (msg) => {
    await onAccountErased(msg);
  },
});
