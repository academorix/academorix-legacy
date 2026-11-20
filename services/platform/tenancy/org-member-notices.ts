import { organizationMemberIntent, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * Organization member added or removed (notification gap NL1): the member is told, in-app + email
 * (`account.organization_member_changed`, the `event-notice` email with the role key only). Pure,
 * so the rules are tested on their own:
 *   - never the person who made the change about their own change (leaving, or adding yourself);
 *   - a member whose address isn't verified yet isn't told here: their access stays inert until
 *     they verify, and identity's verification email is what reaches them;
 *   - notifications live inside one academy, so the notice is delivered in ONE academy of the
 *     member's reach (the first by id, stable across retries); an organization with no academy in
 *     reach has nowhere to deliver it and stays silent.
 * No name, no email address and no academy list rides along: the role key and the change only.
 */

export interface OrgMemberNotice {
  /** The academy the notice is delivered in (`ten_…`). */
  tenantId: string;
  intent: NotificationIntent;
}

export function orgMemberNotice(input: {
  accountId: string;
  actorUserId: string;
  memberUserId: string;
  change: "added" | "removed";
  role: string;
  /** Academies in the member's reach (for a removal: the reach they had). */
  academyIds: readonly string[];
  /** Has the member proven their address? Only checked for an addition. */
  verified: boolean;
  at: Iso;
}): OrgMemberNotice | null {
  if (input.memberUserId === input.actorUserId) return null;
  if (input.change === "added" && !input.verified) return null;
  const tenantId = [...new Set(input.academyIds.filter(Boolean))].sort()[0];
  if (!tenantId) return null;
  return {
    tenantId,
    intent: organizationMemberIntent({
      recipientUserId: input.memberUserId,
      memberId: `${input.accountId}:${input.memberUserId}`,
      change: input.change,
      ...(input.change === "added" ? { role: input.role } : {}),
      at: input.at,
    }),
  };
}
