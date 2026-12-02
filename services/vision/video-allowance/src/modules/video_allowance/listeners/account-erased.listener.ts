import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { error as logError } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { alertOnLastAttempt } from "#lib/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), ACA-2797: the Video Analytics
 * jobs they started stay, so the academy's monthly counts remain right, but no longer say who
 * started them: `user_id` becomes the zero user in every academy with usage rows here, as ai does
 * for its copy. Idempotent; at-least-once (a failure redelivers rather than leave the id behind).
 */
const ERASED_USER_UUID = "00000000-0000-0000-0000-000000000000";

export async function onAccountErased(msg: AccountErasedV1): Promise<{ rows: number }> {
  const orm = await getOrm();
  const tenants =
    // guard-queries: global video_usage_tenants lists the academies with usage here (ids only); each academy is then changed inside withTenant.
    await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>(
        "SELECT tenant_id::text AS tenant_id FROM video_usage_tenants",
      );
  let rows = 0;
  for (const t of tenants) {
    const tenantID = toPublicId("tenant", t.tenant_id);
    try {
      rows += await withTenant(orm, { tenantID }, async (em) => {
        const done = await em.execute<{ id: string }[]>(
          `UPDATE video_usage SET user_id = ?::uuid WHERE user_id = ?::uuid RETURNING id`,
          [ERASED_USER_UUID, fromPublicId("user", msg.userId)],
        );
        return done.length;
      });
    } catch (e) {
      logError("video usage anonymisation failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { rows };
}

export const _accountErased = new Subscription(accountErased, "video-allowance-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("video-allowance-account-erased", msg.userId, () =>
      onAccountErased(msg),
    );
  },
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
