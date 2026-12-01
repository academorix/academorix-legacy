import { Subscription } from "encore.dev/pubsub";

import { mergeAcademies } from "../../lib/account-merge";
import { auditRecorded } from "../../platform/audit/events";
import { accountMerged, type AccountMergedV1 } from "../../platform/identity/events";
import { REPORTS_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "./orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): reports' part, academy by
 * academy (services/lib/account-merge.ts; what moves and why: account-merge-moves.ts). Academies: the
 * message's. Idempotent; one audit line per academy that changed (counts only, never a name).
 */

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "reports",
    orm: await getOrm(),
    msg,
    moves: REPORTS_MERGE_MOVES,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "reports-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
