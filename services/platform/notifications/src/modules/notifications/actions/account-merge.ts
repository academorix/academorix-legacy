import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import {
  countRows,
  mergeAcademies,
  moveAll,
  TENANT_SCOPE,
  type MergedPair,
  type MoveCount,
} from "../../../../../service-kit/account-merge";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { NOTIFICATIONS_MERGE_MOVES } from "./account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): notifications' part,
 * academy by academy (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts).
 * B's push devices and marketing-consent copy are deleted. Academies: the message's. Idempotent; one
 * audit line per academy that changed (counts only).
 */

export async function mergeIn(em: EntityManager, pair: MergedPair): Promise<MoveCount> {
  const moved = await moveAll(em, NOTIFICATIONS_MERGE_MOVES, pair);
  const devices = await countRows(
    em,
    `DELETE FROM push_devices WHERE ${TENANT_SCOPE} AND user_id = ?::uuid`,
    [pair.from.uuid],
  );
  const consents = await countRows(
    em,
    `DELETE FROM marketing_consents WHERE ${TENANT_SCOPE} AND user_id = ?::uuid`,
    [pair.from.uuid],
  );
  return { moved: moved.moved, dropped: moved.dropped + devices + consents };
}

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  return mergeAcademies({
    service: "notifications",
    orm: await getOrm(),
    msg,
    inAcademy: mergeIn,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "notifications-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
