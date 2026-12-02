import { ACADEMORIX_PERMISSIONS } from "@academorix/iam";

import {
  allowedInCustomRole,
  isCustomRole,
} from "../../custom_roles/functions/custom-roles-core.function";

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

/**
 * Permission-, role- and settings-management permissions a guest never holds. Among the built-in
 * roles only owner and admin hold any of them (built-in roles are judged by name, so a guest-held
 * built-in role never carries one; org-guest-grant-rule.test.ts pins it). `goals.settings` (the
 * academy's active-goal limit) is academy-wide settings management (auth realm r3).
 * `notifications.providers.manage` (the academy's own SMS provider credentials, write-only) is too
 * (ACA-2676): it is the only permission that writes, replaces or clears them, through the SMS
 * provider page and the generic settings write alike.
 * `notifications.settings.edit` is not: the academy's notification defaults belong to running a
 * branch (the built-in branch manager holds them through `notifications.*`, minus the provider
 * credentials), so a guest who may be a branch manager may hold it.
 */
export const GUEST_FORBIDDEN_PERMISSIONS: readonly string[] = [
  "iam.grants.manage",
  "settings.tenant.edit",
  "settings.billing.manage",
  "settings.ownership.transfer",
  "goals.settings",
  "notifications.providers.manage",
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

/**
 * The refusal for a custom role edit that would give `count` of its holders, guests of the
 * academy's strict organization, a role they may not hold (auth realm r3). Counted, never named:
 * the editor sees the role's holder count already, and no more is said about who they are.
 */
export function guestCustomRoleEditRefusal(organization: string | null, count: number): string {
  const who = organization?.trim() ? organization.trim() : "This academy's organization";
  const held =
    count === 1
      ? "1 person holding this role is outside its verified domains"
      : `${count} people holding this role are outside its verified domains`;
  return `${who} requires single sign-on, and ${held}: a guest can't hold an owner, admin or settings-managing role. Take the role from them first, or leave out the settings and access-management permissions.`;
}

/** The refusal's words at grant time (the console shows the server's message). */
export function guestAcademyRoleRefusal(organization: string | null): string {
  const who = organization?.trim() ? organization.trim() : "This academy's organization";
  return `${who} requires single sign-on: someone outside its verified domains can't hold an owner, admin or settings-managing role in its academies. Academorix staff use their operator identity instead (apps/academorix/docs/src/internal/runbooks/ops-access.md, step 6.5).`;
}
