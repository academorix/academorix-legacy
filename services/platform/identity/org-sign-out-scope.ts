/*
 * Which sessions "Sign everyone out now" ends (CTO ruling b, 28 Nov 2026; auth realm r2). Only
 * sessions of THIS organization's realms: its own host's sessions, its academies' hosts' sessions,
 * and the members' platform sessions (no realm: the console on the platform host, where they
 * manage this organization's academies). Never an authority's session (an official's place is the
 * authority's, not the organization's), and never a session on another organization's host or an
 * academy host outside this organization. Pure, so it is tested on its own
 * (org-sign-out-scope.test.ts); realm-support.ts runs the same rule as SQL.
 */

export interface OrganizationSessionScope {
  /** acc_… */
  accountId: string;
  /** ten_… of the organization's academies. */
  academyIds: readonly string[];
}

/** Whether a session in realm (`realmKind`, `realmId`) is one this organization may end. */
export function sessionInOrganizationScope(
  realmKind: string | null,
  realmId: string | null,
  scope: OrganizationSessionScope,
): boolean {
  if (realmKind === null) return true;
  if (realmKind === "organization") return realmId === scope.accountId;
  if (realmKind === "academy") return realmId !== null && scope.academyIds.includes(realmId);
  return false;
}
