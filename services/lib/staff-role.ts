/** Roles that are a family, not staff (guardians and athletes) — iam/founder.ts keeps the same set. */
const FAMILY_ROLES = new Set(["guardian", "parent_guardian", "athlete"]);

/**
 * Whether a member holds any staff role. An unpaid academy past the read-only threshold
 * (row 2.71, D-10) is read-only for staff only: families keep booking and paying.
 */
export function holdsStaffRole(grants: readonly { role?: string | null }[]): boolean {
  return grants.some((g) => !!g.role && !FAMILY_ROLES.has(g.role));
}
