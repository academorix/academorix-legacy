import { transferIntents, type NotificationIntent } from "@academorix/domain";

import type { TransferChangedV1 } from "../../academy/people/events";

/*
 * `people.transfer-changed` → intents (notification gap NL3). Pure, so who hears what is tested
 * without a database; `transfer-subscription.ts` resolves the recipients and delivers.
 *
 *   requested  the staff who can decide it: holders of `transfers.approve` whose grant covers the
 *              transfer's scope (in-app + push). The team name only, never the child's name: the
 *              approvals inbox has the details.
 *   approved   the athlete's guardians: the team they move to (in-app + push). A family notice, so
 *              an academy in setup mode or a sandbox reaches them in the inbox only (`deliverIntent`).
 *   rejected, cancelled, completed
 *              nobody here: a rejection or a cancellation was never news to the family (they hear
 *              only of an approved move), and the event carries no requester id to tell.
 *
 * The child's name, the branch names, the requester's name and the date never ride along.
 */

export function transferNoticeIntents(
  m: Pick<TransferChangedV1, "transferId" | "status" | "athleteId" | "toTeamName" | "occurredAt">,
  recipients: { approverUserIds: readonly string[]; guardianUserIds: readonly string[] },
): NotificationIntent[] {
  if (m.status === "requested")
    return transferIntents({
      transferId: m.transferId,
      change: "requested",
      teamName: m.toTeamName,
      athleteId: null,
      recipientUserIds: recipients.approverUserIds,
      at: m.occurredAt,
    });
  if (m.status === "approved")
    return transferIntents({
      transferId: m.transferId,
      change: "approved",
      teamName: m.toTeamName,
      athleteId: m.athleteId,
      recipientUserIds: recipients.guardianUserIds,
      at: m.occurredAt,
    });
  return [];
}

/** Which recipients a status needs resolved (so a status nobody hears costs no lookup). */
export const transferAudience = (status: string): "approvers" | "guardians" | null =>
  status === "requested" ? "approvers" : status === "approved" ? "guardians" : null;
