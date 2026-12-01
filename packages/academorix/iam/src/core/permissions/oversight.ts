import { isAuthorityRole, type AuthorityRole } from "@academorix/domain";

import type { AcademorixGrant } from "./bound";
import { ACADEMORIX_PERMISSIONS, type AcademorixPermission } from "./permissions";

/*
 * Oversight's permissions (ACA-878, CTO ruling 29 Nov): the catalogue keys an authority's officials
 * hold. They sit in the one catalogue (permissions.ts, group "Oversight", restricted) and are held
 * ONLY through an authority role's bundle below: never by an academy role (no "*" reaches them),
 * never in a custom role, an API key or an academy grant (platform/iam refuses them), and an academy
 * member's session never carries one (services/platform/service-kit/grants.ts strips them).
 *
 * An official's grants are derived from their authority role on every check (services/platform/service-kit/grants.ts
 * `toIamGrants`), so a role change or a removal applies to the very next call, and the endpoint asks
 * the permission through the standard helper (`requirePermission`), never the role's name.
 */

/** The prefix of every authority-only key. */
export const AUTHORITY_PERMISSION_PREFIX = "oversight.";

/** Whether `permission` is an authority-only key (never held inside an academy). */
export function isAuthorityOnlyPermission(permission: string): boolean {
  return permission.startsWith(AUTHORITY_PERMISSION_PREFIX);
}

/** Every authority-only key of the catalogue, in catalogue order. */
export const AUTHORITY_PERMISSIONS: readonly AcademorixPermission[] =
  ACADEMORIX_PERMISSIONS.keys.filter(isAuthorityOnlyPermission);

/**
 * Each authority role's bundle of authority-only keys. A role not listed holds none.
 *
 * Video and voice-note answers (CTO ruling 29 Nov: one key per write, each held by exactly the role
 * that held that write before ACA-878): `oversight.answers.settings` by the head of licensing, who owns
 * the authority's setting (`manageSettings`), and `oversight.answers.permit` by the inspector, who
 * records on a visit (`conductInspections`). Neither holds the other's key. The chair, the
 * safeguarding lead, the analyst, the technical director, the call centre and the auditor hold none.
 */
export const AUTHORITY_ROLE_PERMISSIONS: Readonly<
  Partial<Record<AuthorityRole, readonly AcademorixPermission[]>>
> = {
  head_of_licensing: ["oversight.answers.settings"],
  inspector: ["oversight.answers.permit"],
};

/** The authority-only keys an authority role holds (none for an unknown role). */
export function authorityRolePermissions(role: string): readonly AcademorixPermission[] {
  if (!isAuthorityRole(role)) return [];
  return AUTHORITY_ROLE_PERMISSIONS[role] ?? [];
}

/**
 * The authority-only keys moving an official from `fromRole` (null = not a member yet) to `toRole`
 * would add. Rank-bounded granting (ACA-878): an administrator never gives themselves a role that
 * carries a key they do not already hold. Empty when the move adds none.
 */
export function authorityKeysGained(
  fromRole: string | null,
  toRole: string,
): AcademorixPermission[] {
  const held = fromRole === null ? [] : authorityRolePermissions(fromRole);
  return authorityRolePermissions(toRole).filter((p) => !held.includes(p));
}

/** An authority id as one ltree label (`aut_…` keeps letters, digits and `_`). */
const authorityScope = (authorityId: string) => authorityId.replace(/[^A-Za-z0-9_]/g, "_");

/**
 * The grants an official holds in their authority: one single-permission grant per key of their
 * role's bundle, on the authority's own node. Built from the session's principal (identity's
 * authHandler reads `authority_members` on every request), never from a request.
 */
export function authorityGrants(official: {
  userId: string;
  authorityId: string;
  role: string;
}): AcademorixGrant[] {
  const scopePath = authorityScope(official.authorityId);
  return authorityRolePermissions(official.role).map((permission) => ({
    id: `authority:${scopePath}:${official.role}:${permission}`,
    subjectId: official.userId,
    scopePath,
    permission,
  }));
}
