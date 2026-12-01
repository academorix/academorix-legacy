import { withGlobal } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`): the display names marketing keeps "as they
 * were then" on the platform's global website content are replaced, so an erased account's name does
 * not outlive it (audit 16 Nov; ADR 0030: names are read from identity per request where they can be).
 *
 *   site_word_versions      the author, the sender, the chosen approver and the decider of a words
 *                           change (operators with `website_content`): the name column only.
 *   site_language_reads     the operator who recorded a native reader's read: the name column only.
 *
 * The ids stay (they say "the same person" without a name, and `author_id IS NULL` marks the
 * seeded text). The native reader's own name is not an account and is not touched here: it is
 * kept until the operator who recorded it removes it. Starter template versions keep only the
 * operator's name as authorship text (no id), the company's own work product. Idempotent.
 */

/** What an erased account's name reads as in a history row. */
export const ERASED_NAME = "Erased account";

export async function onAccountErasedSiteOps(
  msg: AccountErasedV1,
): Promise<{ words: number; reads: number }> {
  if (msg.version !== 1 || !msg.userId) return { words: 0, reads: 0 };
  return withGlobal(await getOrm(), async (em) => {
    // guard-queries: global platform content (no tenant column); the rows are matched by the erased user's id.
    const words = await em.execute<{ n: number }[]>(
      `WITH u AS (
         UPDATE site_word_versions SET
           author_name    = CASE WHEN author_id    = ? THEN ? ELSE author_name END,
           submitted_name = CASE WHEN submitted_by = ? THEN ? ELSE submitted_name END,
           decided_name   = CASE WHEN decided_by   = ? THEN ? ELSE decided_name END,
           approver_name  = CASE WHEN approver_id  = ? THEN ? ELSE approver_name END
         WHERE author_id = ? OR submitted_by = ? OR decided_by = ? OR approver_id = ?
         RETURNING 1)
       SELECT count(*)::int AS n FROM u`,
      [
        msg.userId,
        ERASED_NAME,
        msg.userId,
        ERASED_NAME,
        msg.userId,
        ERASED_NAME,
        msg.userId,
        ERASED_NAME,
        msg.userId,
        msg.userId,
        msg.userId,
        msg.userId,
      ],
    );
    const reads = await em.execute<{ n: number }[]>(
      `WITH u AS (UPDATE site_language_reads SET recorded_name = ? WHERE recorded_by = ?
                  RETURNING 1) SELECT count(*)::int AS n FROM u`,
      [ERASED_NAME, msg.userId],
    );
    return { words: words[0]?.n ?? 0, reads: reads[0]?.n ?? 0 };
  });
}

export const _siteOpsAccountErased = new Subscription(accountErased, "marketing-site-ops-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("marketing-site-ops-erased", msg.userId, () =>
      onAccountErasedSiteOps(msg),
    );
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
