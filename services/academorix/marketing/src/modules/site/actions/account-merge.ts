import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import {
  countRows,
  mergeAcademies,
  moveAll,
  TENANT_SCOPE,
  type MergedPair,
  type MoveCount,
} from "../../../../../../platform/service-kit/account-merge";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { MARKETING_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): marketing's part, academy by
 * academy (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts). A referral of
 * A by A (B referred A, or A referred B) is not a referral: it goes. Academies: the message's.
 * Idempotent; one audit line per academy that changed (counts only).
 */

export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const moved = await moveAll(em, MARKETING_MERGE_MOVES, pair);
  const selfReferrals = await countRows(
    em,
    `DELETE FROM referrals
      WHERE ${TENANT_SCOPE} AND referrer_user_id = ?::uuid AND referee_user_id = ?::uuid`,
    [pair.to.uuid, pair.to.uuid],
  );
  return { moved: moved.moved, dropped: moved.dropped + selfReferrals };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "marketing",
    orm: await getOrm(),
    msg,
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "marketing-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
