import { toPublicId, fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8): their display name copy on
 * thread membership (`thread_members.name`) and on the messages they sent (`messages.sender_name`)
 * becomes identity's "Deleted user", in every academy. The membership stays (the thread's history
 * still shows who was in it) and so does every message, body and all: a body is safeguarding
 * evidence with its own retention (7 years a minor's thread, 2 otherwise). `messages_guard` still
 * refuses every UPDATE except this one (migration 8): `sender_name` alone, to the placeholder, for
 * the member named in the transaction-local `app.erasing_member`, which is set here for the one
 * statement and cleared right after.
 * Idempotent: a redelivery changes nothing. Where something changed, one audit event (ids and
 * counts only, `messaging_member.erased`) is published inside the academy's transaction, before
 * it commits, with a stable dedupeKey: a failed publish rolls the change back so the redelivery
 * redoes both, and a failed commit republishes the same event (deduplicated).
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
        const names = r[0]?.n ?? 0;
        await em.execute("SELECT set_config('app.erasing_member', ?, true)", [u]);
        const m = await em.execute<{ n: number }[]>(
          `WITH d AS (UPDATE messages SET sender_name = ?
                       WHERE tenant_id = ?::uuid AND sender_user_id = ?::uuid AND sender_name <> ?
                       RETURNING 1)
           SELECT count(*)::int AS n FROM d`,
          [ERASED_NAME, t.tenant_id, u, ERASED_NAME],
        );
        await em.execute("SELECT set_config('app.erasing_member', '', true)");
        const messages = m[0]?.n ?? 0;
        const n = names + messages;
        if (n > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "messaging_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "threadNamesCleared", after: names, class: "internal" },
              { field: "messageNamesCleared", after: messages, class: "internal" },
            ],
            dedupeKey: `messaging.erased:${tenantID}:${msg.userId}`,
          });
        return n;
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
    await alertOnLastAttempt("messaging-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
