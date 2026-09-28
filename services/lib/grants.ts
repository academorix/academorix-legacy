import type { AcademorixGrant } from "@academorix/iam";

import type { AuthData, GrantData } from "./auth-data";

/** AuthData's wire grants as @academorix/iam grants (the subject is the caller). */
export function toIamGrants(a: Pick<AuthData, "userID" | "grants">): AcademorixGrant[] {
  return a.grants.map((g: GrantData) => {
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
}
