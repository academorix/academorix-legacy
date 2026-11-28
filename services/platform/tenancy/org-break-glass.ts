import { organizationBreakGlassIntent, type Iso } from "@academorix/domain";

import type { OrgMemberNotice } from "./org-member-notices";

/*
 * A break-glass sign-in (CTO ruling, 28 Nov 2026): an organization's owner signed in with their
 * passkey while the organization requires its single sign-on (identity org-sso-sign-in.ts). Its
 * other owners and admins are told, in-app. Pure, so the rules are tested on their own:
 *
 *   - owners and admins only (a viewer can't change the sign-in rules, so isn't asked to check);
 *   - never the owner who signed in;
 *   - notifications live inside one academy, so each notice is delivered in ONE academy of the
 *     recipient's reach (the first by id, stable across retries, as org-member-notices.ts); a
 *     member with no academy in reach has nowhere to receive it and is skipped.
 * Ids only ride along: no name, address, device or place.
 */

export interface BreakGlassMember {
  /** usr_… */
  userId: string;
  role: string;
  /** Academies in reach (`ten_…`); null = every academy. */
  academyIds: readonly string[] | null;
}

export function breakGlassNotices(input: {
  accountId: string;
  actorUserId: string;
  members: readonly BreakGlassMember[];
  /** Every academy of the organization (`ten_…`). */
  academyIds: readonly string[];
  at: Iso;
}): OrgMemberNotice[] {
  const all = [...new Set(input.academyIds.filter(Boolean))].sort();
  return input.members.flatMap((m) => {
    if (m.userId === input.actorUserId) return [];
    if (m.role !== "owner" && m.role !== "admin") return [];
    const reach = m.academyIds === null ? all : all.filter((t) => m.academyIds?.includes(t));
    const tenantId = reach[0];
    if (!tenantId) return [];
    return [
      {
        tenantId,
        intent: organizationBreakGlassIntent({
          recipientUserId: m.userId,
          accountId: input.accountId,
          actorUserId: input.actorUserId,
          at: input.at,
        }),
      },
    ];
  });
}
