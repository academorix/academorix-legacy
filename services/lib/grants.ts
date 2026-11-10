import type { AcademorixGrant } from "@academorix/access";

import type { AuthData, GrantData } from "./auth-data";
import { mustStrip, stripSpecialGrants } from "./support-access";

/**
 * AuthData's wire grants as @academorix/iam grants (the subject is the caller). Inside an
 * Impersonation Session without Special Allowance (spec 046) the Stripping List is removed here,
 * so every permission check that goes through AuthData is bounded the same way.
 */
export function toIamGrants(
  a: Pick<AuthData, "userID" | "grants"> & Pick<Partial<AuthData>, "actingFor">,
): AcademorixGrant[] {
  const grants = a.grants.map((g: GrantData) => {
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
