/*
 * A grant gives one subject a role (or a single permission) on a scope path. A grant on a
 * path covers every descendant (ltree `<@`), optionally narrowed by conditions and bounded
 * in time. Grants are the only input to a decision — tenant and scope never come from the
 * request.
 */

interface GrantBase<C extends string> {
  id: string;
  subjectId: string;
  /** ltree path; covers itself and every descendant. */
  scopePath: string;
  /** Narrow every permission of this grant; all must hold. */
  conditions?: readonly C[];
  /** ISO instant the grant starts; absent = already active. */
  startsAt?: string | null;
  /** ISO instant the grant ends (exclusive); absent = open-ended. */
  expiresAt?: string | null;
  /** Why it was given (shown in the Access UI and the audit log). */
  note?: string | null;
}

export type Grant<
  R extends string = string,
  P extends string = string,
  C extends string = string,
> =
  | (GrantBase<C> & { role: R; permission?: undefined })
  | (GrantBase<C> & { permission: P; role?: undefined });

export type GrantStatus = "active" | "scheduled" | "expired";

export function grantStatus(grant: Pick<Grant, "startsAt" | "expiresAt">, now: Date): GrantStatus {
  const t = now.getTime();
  if (grant.startsAt && Date.parse(grant.startsAt) > t) return "scheduled";
  if (grant.expiresAt && Date.parse(grant.expiresAt) <= t) return "expired";
  return "active";
}

/** True when `scopePath` equals or sits under `grantedPath` (ltree `<@`). */
export function isWithin(scopePath: string, grantedPath: string): boolean {
  return scopePath === grantedPath || scopePath.startsWith(`${grantedPath}.`);
}

/** True when a grant on `grantPath` reaches `scopePath` (same node or a descendant). */
export function covers(grantPath: string, scopePath: string): boolean {
  return isWithin(scopePath, grantPath);
}
