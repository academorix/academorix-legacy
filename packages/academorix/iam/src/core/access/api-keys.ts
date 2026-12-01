import { isWithin } from "@academorix/domain";

import { ACADEMORIX_PERMISSIONS, type AcademorixPermission } from "../permissions/permissions";
import { academorixIam, type AcademorixGrant } from "../permissions/bound";
import { isRoleBoundPermission } from "../permissions/role-only";

/*
 * Scoped academy API keys (row 20.30). A key carries a scope (a node path, or the whole
 * academy) and a level per permission group (Full / Read; a group left out is None). It never
 * holds more than its creator: at every request the creator's live grants are narrowed to the
 * key's scope and groups (`apiKeyGrants`). Restricted (special-category) permissions never
 * reach a key.
 */

export type ApiKeyLevel = "full" | "read";
/** Permission-group id → level. A group not listed is None. */
export type ApiKeyPermissions = Readonly<Record<string, ApiKeyLevel>>;

/** "Users & access" → "users_access": the stable id of a catalog group. */
export const apiKeyGroupId = (group: string) =>
  group
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** The groups a key can be given, in catalog order (each with a non-restricted permission). */
export const API_KEY_GROUPS: readonly { id: string; label: string }[] =
  ACADEMORIX_PERMISSIONS.groups()
    .filter((g) => g.permissions.some((p) => !p.restricted))
    .map((g) => ({ id: apiKeyGroupId(g.group), label: g.group }));

const GROUP_IDS = new Set(API_KEY_GROUPS.map((g) => g.id));

/** A permission that only reads (`*.view`, `*.read`) — what a Read level keeps. */
export const isReadPermission = (p: string) => /\.(view|read)$/.test(p);

/** Whether a key with `permissions` may use `p` (before the creator's own grants cap it). */
export function keyAllows(p: AcademorixPermission, permissions: ApiKeyPermissions): boolean {
  const info = ACADEMORIX_PERMISSIONS.info(p);
  // Restricted (special-category), role-only (owner / admin) and owner-only (ACA-2774) permissions
  // (role-only.ts) never reach a key.
  if (info.restricted || isRoleBoundPermission(p)) return false;
  const level = permissions[apiKeyGroupId(info.group)];
  return level === "full" || (level === "read" && isReadPermission(p));
}

/** Problems with a requested permission map (unknown group or level). Empty = valid. */
export function validateApiKeyPermissions(input: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const [k, v] of Object.entries(input)) {
    if (!GROUP_IDS.has(k)) problems.push(`unknown permission group "${k}"`);
    else if (v !== "full" && v !== "read") problems.push(`"${k}" is full or read`);
  }
  return problems;
}

/** The narrower of two nested paths; null when neither contains the other. */
function narrower(grantPath: string, keyPath: string | null): string | null {
  if (keyPath === null || isWithin(grantPath, keyPath)) return grantPath;
  if (isWithin(keyPath, grantPath)) return keyPath;
  return null;
}

/**
 * The creator's grants as the key may use them: one permission grant per (permission, condition
 * set) the creator holds through a grant that overlaps the key's scope, re-rooted inside that
 * scope, limited to the key's groups and levels. Conditions and time bounds are kept.
 */
export function apiKeyGrants(
  grants: readonly AcademorixGrant[],
  key: { scopePath: string | null; permissions: ApiKeyPermissions },
): AcademorixGrant[] {
  const out: AcademorixGrant[] = [];
  for (const g of grants) {
    const scopePath = narrower(g.scopePath, key.scopePath);
    if (!scopePath) continue;
    // Each alternative already carries the role's and the grant's conditions.
    for (const [permission, alternatives] of academorixIam.permissionsOf(g)) {
      if (!keyAllows(permission, key.permissions)) continue;
      alternatives.forEach((conditions, i) =>
        out.push({
          id: `${g.id}:${permission}:${i}`,
          subjectId: g.subjectId,
          permission,
          scopePath,
          conditions: [...conditions],
          startsAt: g.startsAt ?? null,
          expiresAt: g.expiresAt ?? null,
        }),
      );
    }
  }
  return out;
}

/**
 * The most each group may be given at `scopePath` by someone holding `grants` — the create
 * dialog's options and the server's cap. A group absent here can only be None.
 */
export function apiKeyCeiling(
  grants: readonly AcademorixGrant[],
  scopePath: string | null,
  now = new Date(),
): Record<string, ApiKeyLevel> {
  const out: Record<string, ApiKeyLevel> = {};
  const held = academorixIam.resolvePermissions(grants, scopePath, { now });
  for (const p of ACADEMORIX_PERMISSIONS.keys) {
    if (!held.mayHave(p)) continue;
    const info = ACADEMORIX_PERMISSIONS.info(p);
    if (info.restricted || isRoleBoundPermission(p)) continue;
    const id = apiKeyGroupId(info.group);
    if (!isReadPermission(p)) out[id] = "full";
    else out[id] ??= "read";
  }
  return out;
}

/** Levels above the ceiling (the server refuses the key). Empty = within the creator's grants. */
export function aboveCeiling(
  permissions: ApiKeyPermissions,
  ceiling: Readonly<Record<string, ApiKeyLevel>>,
): string[] {
  return Object.entries(permissions).flatMap(([group, level]) => {
    const max = ceiling[group];
    return !max || (level === "full" && max === "read") ? [group] : [];
  });
}
