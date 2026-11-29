import { authorityGrants, isAuthorityOnlyPermission, type AcademorixGrant } from "@academorix/iam";

import type { AuthData, GrantData } from "./auth-data";
import { mustStrip, stripSpecialGrants } from "./support-access";

/**
 * AuthData's wire grants as @academorix/iam grants (the subject is the caller). Inside an
 * Impersonation Session without Special Allowance (spec 046) the Stripping List is removed here,
 * so every permission check that goes through AuthData is bounded the same way.
 *
 * Oversight (ACA-878): an authority principal holds only its authority role's bundle of
 * authority-only keys (`authorityGrants`, @academorix/iam), derived here from the principal the
 * authHandler read from `authority_members` on this request; it never holds an academy grant. An
 * academy member never holds an authority-only key, even if a grant carrying one were stored.
 */
export function toIamGrants(
  a: Pick<AuthData, "userID" | "grants"> &
    Pick<Partial<AuthData>, "actingFor" | "principal" | "authority">,
): AcademorixGrant[] {
  if (a.principal === "authority")
    return a.authority
      ? authorityGrants({
          userId: a.userID,
          authorityId: a.authority.authorityID,
          role: a.authority.role,
        })
      : [];
  const academy = a.grants.filter(
    (g: GrantData) => !(g.permission && isAuthorityOnlyPermission(g.permission)),
  );
  const grants = academy.map((g: GrantData) => {
    const base = {
      id: g.id,
      subjectId: a.userID,
      scopePath: g.scopePath,
      conditions: g.conditions as AcademorixGrant["conditions"],
      startsAt: g.startsAt,
      expiresAt: g.expiresAt,
    };
    return (
      g.role ? { ...base, role: g.role } : { ...base, permission: g.permission }
    ) as AcademorixGrant;
  });
  return mustStrip(a.actingFor) ? stripSpecialGrants(grants) : grants;
}
