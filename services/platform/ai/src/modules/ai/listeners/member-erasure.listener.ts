import { toPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { AiOutsideCallRow, AiUsageRow, AiVideoUsageRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8): their usage rows stay so the
 * academy's monthly counts and billing remain right, but they no longer say who made the call —
 * the user id becomes ERASED_USER in every academy the member used AI in. Idempotent. The same
 * for the Video Analytics jobs they started (`ai_video_usage`) and their outside-assistant call
 * counters (`ai_outside_calls`, ACA-2751: the zero user is outside that table's unique key, so
 * several erased members' counters never collide).
 */
export const ERASED_USER = toPublicId("user", "00000000-0000-0000-0000-000000000000");

export async function onAccountErased(msg: AccountErasedV1): Promise<{ rows: number }> {
  const orm = await getOrm();
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  let rows = 0;
  for (const t of tenants) {
    const tenantID = toPublicId("tenant", t.tenant_id);
    try {
      rows += await withTenant(orm, { tenantID }, async (em) => {
        const calls = await em.nativeUpdate(
          AiUsageRow,
          { userId: msg.userId },
          { userId: ERASED_USER },
        );
        const videos = await em.nativeUpdate(
          AiVideoUsageRow,
          { userId: msg.userId },
          { userId: ERASED_USER },
        );
        const outside = await em.nativeUpdate(
          AiOutsideCallRow,
          { userId: msg.userId },
          { userId: ERASED_USER },
        );
        return calls + videos + outside;
      });
    } catch (e) {
      logError("AI usage anonymisation failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e; // at-least-once: redeliver rather than leave the member's id behind
    }
  }
  return { rows };
}

export const _accountErased = new Subscription(accountErased, "ai-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("ai-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
