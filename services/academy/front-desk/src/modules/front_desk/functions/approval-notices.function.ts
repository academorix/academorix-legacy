// Academorix file contract:
// Purpose: approval notices function, part of the front_desk module.
// Boundary: what approval-notices.function declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import {
  approvalDecidedIntent,
  staffIntents,
  type Iso,
  type NotificationIntent,
} from "@academorix/domain";

/*
 * Who hears about an approval request (pure: no Encore, tested on its own).
 *
 *   raised    the people who can open and decide it: holders of `approvals.view` whose grant
 *             covers the request's scope. A tenant-wide request (no scope) belongs to the whole
 *             academy, so only a grant on the academy root covers it: a branch-scoped approver
 *             is not told about a request they may not be able to open.
 *   decided   the requester, approved or declined, nothing else.
 *
 * Nobody is told about their own action: the requester is left out of "raised", the decider out
 * of "decided".
 */

/**
 * The scope an approver's grant must cover: the request's own, or the academy root (looked up
 * only then) for a tenant-wide request.
 */
export async function approversScope(
  scopePath: string | null | undefined,
  rootPath: () => Promise<string>,
): Promise<string> {
  return scopePath || rootPath();
}

/** Kind-only notices to the approvers of a new request, never to the person who raised it. */
export function approverIntents(input: {
  approvalId: string;
  kind: string;
  holderUserIds: readonly string[];
  requesterUserId: string;
  at: Iso;
}): NotificationIntent[] {
  return staffIntents({
    kind: "approval_requested",
    recordId: input.approvalId,
    data: { approvalId: input.approvalId, kind: input.kind },
    recipientUserIds: [...new Set(input.holderUserIds)].filter((u) => u !== input.requesterUserId),
    at: input.at,
  });
}

export interface DecidedApproval {
  id: string;
  requestedBy: string | null;
  outcome: "approved" | "declined";
}

/** The outcome, to each requester: never to the person who decided, never without a requester. */
export function requesterIntents(
  decided: readonly DecidedApproval[],
  deciderUserId: string,
  at: Iso,
): NotificationIntent[] {
  return decided
    .filter((d) => d.requestedBy && d.requestedBy !== deciderUserId)
    .map((d) =>
      approvalDecidedIntent({
        recipientUserId: d.requestedBy!,
        approvalId: d.id,
        outcome: d.outcome,
        at,
      }),
    );
}
