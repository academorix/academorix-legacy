import {
  ACADEMORIX_PERMISSIONS,
  API_KEY_GROUPS,
  isAuthorityOnlyPermission,
  isRoleBoundPermission,
  keyAllows,
  validateApiKeyPermissions,
  type AcademorixPermission,
} from "@academorix/iam";

/*
 * Custom roles (ADR 0032), the pure part: the role key, expansion of groups into permissions,
 * and validation. No I/O, so it is unit-tested without Encore.
 */

export const CUSTOM_ROLE_PREFIX = "custom:";
export const isCustomRole = (role: string | null | undefined): role is string =>
  !!role && role.startsWith(CUSTOM_ROLE_PREFIX);
export const customRoleKey = (publicId: string) => `${CUSTOM_ROLE_PREFIX}${publicId}`;
export const customRoleIdOf = (role: string) => role.slice(CUSTOM_ROLE_PREFIX.length);

/** Permissions a custom role may never hold, whatever its groups. */
const NEVER = new Set<string>(["iam.grants.manage"]);

/**
 * Whether `p` may sit in a custom role. A role-only permission (`staff.security.reset`, ACA-2767:
 * owners and admins only) and an owner-only one (`settings.ownership.transfer`, ACA-2774) never do
 * (@academorix/iam role-only.ts).
 */
export function allowedInCustomRole(p: string): boolean {
  if (NEVER.has(p) || isRoleBoundPermission(p)) return false;
  // Oversight's keys (ACA-878) are an authority's, never an academy's, restricted or not.
  if (isAuthorityOnlyPermission(p)) return false;
  try {
    return !ACADEMORIX_PERMISSIONS.info(p as AcademorixPermission).restricted;
  } catch {
    return false;
  }
}

/** The permission keys a group map expands to (restricted and never-listed keys left out). */
export function expandGroups(groups: Record<string, string>): string[] {
  return ACADEMORIX_PERMISSIONS.keys.filter(
    (p) => allowedInCustomRole(p) && keyAllows(p, groups as Parameters<typeof keyAllows>[1]),
  );
}

/** Keep only what may still be resolved (defence in depth at resolve time). */
export const resolvable = (permissions: readonly string[]): string[] =>
  permissions.filter(allowedInCustomRole);

export interface CustomRoleInput {
  name: string;
  description?: string | null;
  groups: Record<string, string>;
}

/** Problems with a role definition, worded for the person editing it. Empty = valid. */
export function validateCustomRole(input: CustomRoleInput): string[] {
  const problems: string[] = [];
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) problems.push("Name the role in 2 to 60 characters");
  if ((input.description ?? "").length > 300)
    problems.push("Keep the description under 300 characters");
  problems.push(...validateApiKeyPermissions(input.groups));
  if (!problems.length && expandGroups(input.groups).length === 0)
    problems.push("Pick at least one permission group");
  return problems;
}

export { API_KEY_GROUPS };
