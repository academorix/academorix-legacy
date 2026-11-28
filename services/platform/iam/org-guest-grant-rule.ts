import { ACADEMORIX_PERMISSIONS } from "@academorix/iam";

import { allowedInCustomRole, isCustomRole } from "./custom-roles-core";

/*
 * Which academy-level grants a guest may not hold (CTO ruling c, 28 Nov 2026). In an academy of an
 * organization that requires single sign-on, a guest of that organization (an address on none of
 * its verified domains) never holds:
 *
 *   - the academy's `owner` or `admin` role;
 *   - a single permission grant of a permission-, role- or settings-management permission
 *     (`GUEST_FORBIDDEN_PERMISSIONS`);
 *   - a custom role holding any of those, or one ranking at admin: it holds every permission an
 *     admin holds that a custom role may hold (`ADMIN_RANK_PERMISSIONS`).
 *
 * Pure, so it is tested on its own (org-guest-grant-rule.test.ts); org-guest-grants.ts applies it at
 * grant time (a direct grant, a staff invite and its acceptance) and identity applies it at sign-in
 * through `guestForbiddenAcademyGrants`.
 */

/** Academy roles a guest of a strict organization never holds. */
export const GUEST_FORBIDDEN_ACADEMY_ROLES: readonly string[] = ["owner", "admin"];

/** Permission-, role- and settings-management permissions a guest never holds. */
export const GUEST_FORBIDDEN_PERMISSIONS: readonly string[] = [
  "iam.grants.manage",
  "settings.tenant.edit",
  "settings.billing.manage",
  "settings.ownership.transfer",
];

/** What admin holds that a custom role may hold: a custom role with all of them ranks at admin. */
export const ADMIN_RANK_PERMISSIONS: readonly string[] = ACADEMORIX_PERMISSIONS.keys.filter(
  (p) =>
    allowedInCustomRole(p) &&
    !["settings.billing.manage", "settings.ownership.transfer"].includes(p),
);

/** A grant as the rule sees it: a role (built in or `custom:…` with its permissions) or one permission. */
export interface AcademyGrantShape {
  role: string | null;
  permission: string | null;
  /** A custom role's permissions (ignored for a built-in role). */
  customPermissions?: readonly string[] | null;
}

/** Whether a custom role's permissions rank at admin or hold a management permission. */
export function customRoleForbiddenToGuests(permissions: readonly string[]): boolean {
  if (permissions.some((p) => GUEST_FORBIDDEN_PERMISSIONS.includes(p))) return true;
  return (
    ADMIN_RANK_PERMISSIONS.length > 0 &&
    ADMIN_RANK_PERMISSIONS.every((p) => permissions.includes(p))
  );
}

/** Whether a guest of a strict organization may not hold this academy grant (pure). */
export function guestForbiddenAcademyGrant(g: AcademyGrantShape): boolean {
  if (g.permission) return GUEST_FORBIDDEN_PERMISSIONS.includes(g.permission);
  if (!g.role) return false;
  if (isCustomRole(g.role)) return customRoleForbiddenToGuests(g.customPermissions ?? []);
  return GUEST_FORBIDDEN_ACADEMY_ROLES.includes(g.role);
}

/** The word a record keeps for such a grant: the role key, or `permission:<key>`. */
export function academyGrantWord(g: AcademyGrantShape): string {
  return g.permission ? `permission:${g.permission}` : (g.role ?? "");
}

/** The refusal's words at grant time (the console shows the server's message). */
export function guestAcademyRoleRefusal(organization: string | null): string {
  const who = organization?.trim() ? organization.trim() : "This academy's organization";
  return `${who} requires single sign-on: someone outside its verified domains can't hold an owner, admin or settings-managing role in its academies. Academorix staff use their operator identity instead (docs/runbooks/ops-access.md, step 6.5).`;
}
