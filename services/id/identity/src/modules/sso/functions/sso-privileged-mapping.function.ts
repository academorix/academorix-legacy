/**
 * @file sso-privileged-mapping.function.ts
 * @description Purpose: which directory-group mappings a single sign-on save SETS or CHANGES that
 * give a role holding always-asked acts (CTO ruling 3 Dec, ACA-3565): saving one is the
 * always-asked `privilegedRole` act ("Confirm it's you" for the member saving it, and audited).
 * Applying a saved mapping when someone signs in, or through SCIM, asks nothing: only the save.
 * Boundary: pure (no Encore, no database); sso.action.ts reads the saved rows and asks the step-up.
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-3565.
 *
 *   ssoPrivilegedMappingChanges(saved, next)   ->  ["Heads"]   (the groups that now give admin anew)
 *
 * - An organization's groups give admin or viewer (never owner: parseGroupRoles refuses it). Admin
 *   is the organization's own `privilegedRole` (giving organization admin is always asked, ACA-3565
 *   f3), so a group mapped to admin is privileged; a viewer is not.
 * - A mapping is set or changed when its group had no mapping, had another role, or reached other
 *   academies. Saving the same admin mapping again (a label or certificate change) asks nothing,
 *   nor does removing one or narrowing a group to viewer.
 * - Reach is compared by value: the academies in any order, "every academy" as null.
 */

/** One directory-group mapping as saved or as sent (the reach as stored, or as parsed). */
export interface SsoGroupMapping {
  group: string;
  role: string;
  reach: unknown;
}

/** The organization roles a directory group may give that hold always-asked acts. */
export const SSO_PRIVILEGED_ORG_ROLES: readonly string[] = ["admin"];

/** The reach as one comparable value: the sorted academies, or "all" for every academy. */
function reachKey(reach: unknown): string {
  let r: unknown = reach;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return `raw:${r}`;
    }
  }
  const ids = r !== null && typeof r === "object" ? Reflect.get(r, "academyIds") : undefined;
  if (ids === null || ids === undefined) return "all";
  if (!Array.isArray(ids)) return `raw:${JSON.stringify(r)}`;
  return JSON.stringify(ids.map(String).sort());
}

/**
 * The groups whose mapping in `next` gives a privileged role and is new or changed against
 * `saved` (the connection's mapping before this save). Empty: the save asks nothing.
 */
export function ssoPrivilegedMappingChanges(
  saved: readonly SsoGroupMapping[],
  next: readonly SsoGroupMapping[],
): string[] {
  const before = new Map(saved.map((m) => [m.group, m]));
  return next
    .filter((m) => SSO_PRIVILEGED_ORG_ROLES.includes(m.role))
    .filter((m) => {
      const was = before.get(m.group);
      return !was || was.role !== m.role || reachKey(was.reach) !== reachKey(m.reach);
    })
    .map((m) => m.group);
}
