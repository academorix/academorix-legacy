import type { AcademorixPermission } from "./permissions";

/*
 * Role-only permissions (ACA-2767, ACA-2771): held only through the owner and admin roles ("*" in roles.ts),
 * never by anyone else. "Never granted to guests or by API key" reads, in this catalogue:
 *
 *   - a custom role never holds one (services/platform/iam custom-roles-core.ts `allowedInCustomRole`);
 *   - a direct permission grant of one is refused (services/platform/iam grants.ts `validateGrant`);
 *   - an API key never reaches one, whatever its groups (api-keys.ts `keyAllows`, `apiKeyCeiling`);
 *   - no other built-in role names one (role-only.test.ts pins it).
 *
 * The endpoint that uses one still checks the owner or admin role over the whole academy itself
 * (identity/staff-factor-reset.ts): this list keeps the permission from being handed out, the endpoint
 * keeps a session that somehow carried it from acting.
 */
export const ROLE_ONLY_PERMISSIONS: readonly AcademorixPermission[] = [
  "staff.security.reset",
  // ACA-2771: propose a staff member's new sign-in address (identity/email-change-proposal.ts).
  "staff.email.propose",
];

/** The built-in roles that hold every role-only permission. */
export const ROLE_ONLY_HOLDERS: readonly string[] = ["owner", "admin"];

/** Whether `permission` is held only through the owner and admin roles. */
export function isRoleOnlyPermission(permission: string): boolean {
  return ROLE_ONLY_PERMISSIONS.some((p) => p === permission);
}
