import { Subscription } from "encore.dev/pubsub";

import { mergeAcademies } from "#lib/account-merge";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { VIDEO_ALLOWANCE_MERGE_MOVES } from "../functions/account-merge-moves";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): video-allowance's part,
 * academy by academy (what moves and why: account-merge-moves.ts). Idempotent; one audit line per
 * academy that changed (counts only).
 */
export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "video-allowance",
    orm: await getOrm(),
    msg,
    moves: VIDEO_ALLOWANCE_MERGE_MOVES,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "video-allowance-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
