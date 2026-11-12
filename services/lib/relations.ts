import { isWithin } from "@academorix/domain";
import { check, type AcademorixPermission } from "@academorix/iam";

import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import { toIamGrants } from "./grants";

/*
 * Conditional permissions (`own-teams`, `own-children`, `self`, `own-records`) need the
 * caller's relationship sets. They are resolved server-side — from the caller's grants and
 * from the service's own read models (guardian / athlete / staff links) — never from input.
 *
 *   own-teams     a team is the caller's when one of their grants covers the team's node
 *                 (coach grants are given on the team node), so `teamIds` is derived per object;
 *   own-children  guardian links the service keeps as a read model;
 *   self          the athlete record linked to the caller's user.
 */
export interface Relations {
  childIds?: readonly string[];
  athleteId?: string | null;
}

export interface CheckedObject {
  type: string;
  id: string;
  scopePath: string;
  /** Team ids (own-teams), athlete ids (own-children / self), author user ids (own-records). */
  ownerIds: readonly string[];
}

/** Whether the caller's grants cover `scopePath`. */
export function coversPath(a: Pick<AuthData, "grantedPaths">, scopePath: string): boolean {
  return a.grantedPaths.some((g) => isWithin(scopePath, g));
}

/** Whether the caller holds `role` on a grant covering `scopePath`. */
export function hasRoleOn(a: Pick<AuthData, "grants">, role: string, scopePath: string): boolean {
  return a.grants.some((g) => g.role === role && isWithin(scopePath, g.scopePath));
}

/**
 * History imports (backlog J2) are for the academy's owners and admins only: the caller holds one
 * of those roles anywhere (the door) / over this node (each team or session in the file).
 */
export function isOwnerOrAdmin(a: Pick<AuthData, "grants">): boolean {
  return a.grants.some((g) => g.role === "owner" || g.role === "admin");
}
export function isOwnerOrAdminOn(a: Pick<AuthData, "grants">, scopePath: string): boolean {
  return hasRoleOn(a, "owner", scopePath) || hasRoleOn(a, "admin", scopePath);
}

/** `check(caller, permission, object)` with the caller's relationship sets filled in. */
export function allowedOn(
  a: AuthData,
  permission: AcademorixPermission,
  object: CheckedObject,
  rel: Relations = {},
): boolean {
  const teamIds = coversPath(a, object.scopePath) ? [...object.ownerIds] : [];
  return check(
    toIamGrants(a),
    {
      id: a.userID,
      teamIds,
      childIds: [...(rel.childIds ?? [])],
      athleteId: rel.athleteId ?? null,
    },
    permission,
    {
      type: object.type,
      id: object.id,
      scopePath: object.scopePath,
      ownerIds: [...object.ownerIds],
    },
  );
}

/** `allowedOn`, or `permission_denied` with `message`. */
export function requireOn(
  a: AuthData,
  permission: AcademorixPermission,
  object: CheckedObject,
  rel: Relations = {},
  message = `missing permission ${permission}`,
): void {
  if (!allowedOn(a, permission, object, rel))
    throw coded.permissionDenied("missing_permission", message);
}
