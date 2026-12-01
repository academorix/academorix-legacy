import { withGlobal } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { mergeAcademies, mergedPairOf } from "../../../../../../platform/service-kit/account-merge";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  accountMerged,
  type AccountMergedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { SAFETY_MERGE_MOVES } from "../functions/account-merge-moves";
import { getOrm } from "../../../database/orm";

/*
 * Account B merged into account A (`identity.account-merged`, ACA-2777): safety's part, academy by
 * academy (services/platform/service-kit/account-merge.ts; what moves and why: account-merge-moves.ts). Safety keeps
 * its own read model of guardians and logins, so it moves its copies itself (people's links move in
 * people). Academies: the message's and `safety_tenants_of_user` (migration 10). Idempotent; one
 * audit line per academy that changed (ids and counts, never a name, a case or a medical value).
 */

export async function onAccountMerged(
  msg: AccountMergedV1,
): Promise<{ tenants: number; rows: number }> {
  const pair = mergedPairOf(msg);
  if (!pair) return { tenants: 0, rows: 0 };
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ t: string }[]>(`SELECT safety_tenants_of_user(?::uuid) AS t`, [pair.from.uuid]),
  );
  return mergeAcademies({
    service: "safety",
    orm,
    msg,
    found: found.map((f) => f.t),
    moves: SAFETY_MERGE_MOVES,
    publish: (m) => auditRecorded.publish(m),
  });
}

export const _accountMerged = new Subscription(accountMerged, "safety-account-merged", {
  handler: async (msg) => {
    await onAccountMerged(msg);
  },
});
