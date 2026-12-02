/**
 * @file staff-limits.ts
 * @description The grants of a member the ACA-1372 ruling limits (staff under 18 and volunteers):
 * they never see medical, safeguarding or payroll data, whatever role they hold.
 *
 * Purpose: iam's resolve path (`resolveGrants`) passes a limited member's grants through
 * `limitGrantData` before they reach AuthData, so every permission check in every service sees the
 * limited set; a role that would imply a limited permission is expanded and the permission
 * dropped (the support-access Stripping List mechanism, `support-access.ts`, with this list).
 * Raising a safeguarding concern stays: anyone working with children must be able to raise one.
 * Boundary: pure; no I/O. The standing itself is the safety service's (`staff_standing`), pushed
 * to iam as `grant_versions.volunteer` / `adult_on` (iam `staff-limits.action.ts`).
 * Governing contract: Linear ACA-1372 (CTO ruling 27 Nov, final 2 Dec).
 */
import { ACADEMORIX_ROLES } from "@academorix/iam";

import type { GrantData } from "./auth-data";

/** Exact keys a limited member never holds. */
export const LIMITED_PERMISSIONS: readonly string[] = [
  "safeguarding.cases.read",
  "safeguarding.cases.manage",
  // safeguarding oversight of messages and community posts (DSL rota)
  "messages.oversee",
  "community.oversee",
  // reveals of special-category values in the audit log (medical, safeguarding)
  "audit.reveal_special",
];

/** Key prefixes a limited member never holds: every medical and payroll key. */
export const LIMITED_PREFIXES: readonly string[] = ["medical.", "payroll."];

/** Whether `permission` is one a limited member never holds. */
export function isLimitedPermission(permission: string): boolean {
  return (
    LIMITED_PERMISSIONS.includes(permission) ||
    LIMITED_PREFIXES.some((p) => permission.startsWith(p))
  );
}

/** A member's standing as iam keeps it with their grants version. */
export interface StaffLimits {
  volunteer: boolean;
  /** The day they turn 18 (`YYYY-MM-DD`); null when recorded as an adult or never recorded. */
  adultOn: string | null;
}

/** Whether the limits apply at `now`: a volunteer, or before the 18th birthday (UTC day). */
export function limitedAt(limits: StaffLimits | null | undefined, now: Date): boolean {
  if (!limits) return false;
  if (limits.volunteer) return true;
  return !!limits.adultOn && now.toISOString().slice(0, 10) < limits.adultOn;
}

type RoleTable = Record<string, (typeof ACADEMORIX_ROLES)[keyof typeof ACADEMORIX_ROLES]>;

/**
 * A limited member's grants without the limited permissions: a permission grant on the list is
 * dropped; a role grant becomes one permission grant per (permission, condition set) the role
 * holds, minus the list, on the same node and dates. An unknown role is dropped (fail closed):
 * custom roles were already expanded to permissions by iam.
 */
export function limitGrantData(grants: readonly GrantData[]): GrantData[] {
  const out: GrantData[] = [];
  for (const g of grants) {
    if (!g.role) {
      if (g.permission && !isLimitedPermission(g.permission)) out.push(g);
      continue;
    }
    const role = (ACADEMORIX_ROLES as RoleTable)[g.role];
    if (!role) continue;
    for (const [permission, alternatives] of role.grants) {
      if (isLimitedPermission(permission)) continue;
      for (const when of alternatives)
        out.push({
          id: g.id,
          role: null,
          permission,
          scopePath: g.scopePath,
          conditions: [...new Set([...g.conditions, ...when])],
          startsAt: g.startsAt,
          expiresAt: g.expiresAt,
        });
    }
  }
  return out;
}
