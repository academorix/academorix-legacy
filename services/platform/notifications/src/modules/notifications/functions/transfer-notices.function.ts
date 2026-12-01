import { transferIntents, type NotificationIntent } from "@academorix/domain";

import type { TransferChangedV1 } from "../../../../../../academorix/academy/people/src/infra/topics";

/*
 * `people.transfer-changed` → intents (notification gap NL3). Pure, so who hears what is tested
 * without a database; `transfer-subscription.ts` resolves the recipients and delivers.
 *
 *   requested  the staff who can decide it: holders of `transfers.approve` whose grant covers the
 *              transfer's scope, never the requester themself (in-app + push). The team name
 *              only, never the child's name: the approvals inbox has the details.
 *   approved   the athlete's guardians (the team they move to) and the requester (in-app + push).
 *              A family notice, so an academy in setup mode or a sandbox reaches them in the
 *              inbox only (`deliverIntent`).
 *   rejected   the requester only, as "declined" (the family was never told of the request).
 *   cancelled, completed
 *              nobody: a cancellation is the requester's own act, a completion follows an approval.
 *
 * The child's name, the branch names, the requester's name and the date never ride along. Older
 * messages without `requestedByUserId` simply tell no requester.
 */

type TransferMsg = Pick<
  TransferChangedV1,
  "transferId" | "status" | "athleteId" | "toTeamName" | "occurredAt" | "requestedByUserId"
>;

export function transferNoticeIntents(
  m: TransferMsg,
  recipients: { approverUserIds: readonly string[]; guardianUserIds: readonly string[] },
): NotificationIntent[] {
  const requester = m.requestedByUserId ?? null;
  if (m.status === "requested")
    return transferIntents({
      transferId: m.transferId,
      change: "requested",
      teamName: m.toTeamName,
      athleteId: null,
      recipientUserIds: recipients.approverUserIds.filter((u) => u !== requester),
      at: m.occurredAt,
    });
  if (m.status === "approved")
    return transferIntents({
      transferId: m.transferId,
      change: "approved",
      teamName: m.toTeamName,
      athleteId: m.athleteId,
      recipientUserIds: [...recipients.guardianUserIds, ...(requester ? [requester] : [])],
      at: m.occurredAt,
    });
  if (m.status === "rejected" && requester)
    return transferIntents({
      transferId: m.transferId,
      change: "declined",
      teamName: m.toTeamName,
      athleteId: m.athleteId,
      recipientUserIds: [requester],
      at: m.occurredAt,
    });
  return [];
}

/** Which recipients a status needs resolved (so a status nobody hears costs no lookup). */
export const transferAudience = (status: string): "approvers" | "guardians" | null =>
  status === "requested" ? "approvers" : status === "approved" ? "guardians" : null;
