import { Subscription } from "encore.dev/pubsub";

import { mergeAcademies } from "../../lib/account-merge";
import { auditRecorded } from "../audit/events";
import { accountMerged, type AccountMergedV1 } from "../identity/events";
import { AI_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "./orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): ai's part, academy by
 * academy (services/lib/account-merge.ts; what moves and why: account-merge-moves.ts). Academies: the
 * message's. Idempotent; one audit line per academy that changed (counts only).
 */

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "ai",
    orm: await getOrm(),
    msg,
    moves: AI_MERGE_MOVES,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "ai-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
