import { isWithin } from "@academorix/domain";
import { resolvePermissions, type AcademorixPermission } from "@academorix/access";

import type { AuthData } from "./auth-data";
import { toIamGrants } from "./grants";

/*
 * Staff reads with a coach in the room. A console list (athletes, sessions, registers) is
 * visible where the caller holds its permission unconditionally (owner, admin, branch manager,
 * front desk …) and — for coaches, whose permissions are `own-teams` — only on the team nodes
 * they hold a coach grant on. Every other grant the caller has (a parent's tenant-wide
 * `parent_guardian`, say) widens nothing: `grantedPaths` alone is not a staff scope.
 *
 * Coach grants are given on the team's scope node (tenancy's structure makes a team a node),
 * so "teams where they hold a coach grant" is "rows under a coach grant's path".
 */

/** Roles whose staff reads stop at their teams. */
export const COACH_ROLES: readonly string[] = ["coach", "head_coach"];

/** Grant paths where the caller holds `permission` without a condition. */
export function unconditionalPaths(
  a: Pick<AuthData, "userID" | "grants" | "actingFor">,
  permission: AcademorixPermission,
): string[] {
  const out: string[] = [];
  for (const g of a.grants) {
    const one = toIamGrants({ userID: a.userID, grants: [g], actingFor: a.actingFor });
    if (resolvePermissions(one, g.scopePath).has(permission)) out.push(g.scopePath);
  }
  return [...new Set(out)];
}

/** The team nodes the caller coaches (paths of their `coach` / `head_coach` grants). */
export function coachPaths(a: Pick<AuthData, "grants">): string[] {
  return [
    ...new Set(
      a.grants
        .filter((g) => g.role !== null && COACH_ROLES.includes(g.role))
        .map((g) => g.scopePath),
    ),
  ];
}

export interface StaffReadScope {
  /** Paths the read covers without a condition. */
  staff: string[];
  /** Team nodes the caller coaches (outside `staff`). */
  coach: string[];
  /** `staff` ∪ `coach`, narrowed to the active scope (X-Scope-Path) when one is set. */
  paths: string[];
}

/**
 * Where a staff read of `permission` may look. Empty `paths` ⇒ the caller is not staff for it
 * (the handler answers `permission_denied`). The active scope narrows, never widens.
 */
export function staffReadScope(
  a: Pick<AuthData, "userID" | "grants" | "activeScopePath">,
  permission: AcademorixPermission,
): StaffReadScope {
  const staff = unconditionalPaths(a, permission);
  const coach = coachPaths(a).filter((p) => !staff.some((s) => isWithin(p, s)));
  let paths = [...staff, ...coach];
  const active = a.activeScopePath;
  if (active) {
    // Inside a covered path: the active node. Above one (a branch over a coached team): those
    // paths under it. Unrelated: nothing.
    paths = paths.some((p) => isWithin(active, p))
      ? [active]
      : paths.filter((p) => isWithin(p, active));
  }
  return { staff, coach, paths };
}

/** Whether `scopePath` sits under a team the caller coaches. */
export function coachesAt(a: Pick<AuthData, "grants">, scopePath: string): boolean {
  return coachPaths(a).some((p) => isWithin(scopePath, p));
}
