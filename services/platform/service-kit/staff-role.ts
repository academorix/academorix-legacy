/** Roles that are a family, not staff (guardians and athletes) — iam/founder.ts keeps the same set. */
const FAMILY_ROLES = new Set(["guardian", "parent_guardian", "athlete"]);

/** Whether a role key is a family role (guardian, parent / guardian, athlete). */
export const isFamilyRole = (role: string): boolean => FAMILY_ROLES.has(role);

/**
 * Whether a member holds any staff role. An unpaid academy past the read-only threshold
 * (row 2.71, D-10) is read-only for staff only: families keep booking and paying.
 *
 * A quick test on AuthData grants: it sees built-in roles only (a custom role reaches AuthData
 * expanded into plain permissions) and ignores grant dates. Where being staff decides access to
 * something (staff official photos), ask iam's `activeStaff` instead.
 */
export function holdsStaffRole(grants: readonly { role?: string | null }[]): boolean {
  return grants.some((g) => !!g.role && !FAMILY_ROLES.has(g.role));
}
