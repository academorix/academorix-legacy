import {
  academorixIam,
  grantStatus,
  isAuthorityOnlyPermission,
  isOwnerOnlyPermission,
  isRoleOnlyPermission,
  type AcademorixGrant,
} from "@academorix/iam";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { GrantData } from "#lib/auth-data";
import { limitGrantData, limitedAt } from "#lib/staff-limits";
import { grantsCache } from "../../../infra/cache";
import {
  customRoleIdOf,
  isCustomRole,
  resolvable,
} from "../../custom_roles/functions/custom-roles-core.function";
import { extendsInTime } from "../actions/dsl-nominations-rules";
import {
  CustomRoleRow,
  GrantRow,
  GrantVersion,
  type Grant,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Grants: persistence, the resolve path behind the authHandler, and the cache.
 * Decisions are @academorix/iam's (`resolvePermissions`, `check`, `validateGrant`).
 */

export interface GrantWire {
  id: string;
  subjectUserId: string;
  role: string | null;
  permission: string | null;
  scopeId: string;
  scopePath: string;
  conditions: string[];
  startsAt: string | null;
  expiresAt: string | null;
  note: string | null;
  /** active | scheduled | expired | revoked */
  status: string;
  createdAt: string;
  revokedAt: string | null;
}

export function grantWire(g: Grant, now = new Date()): GrantWire {
  return {
    id: g.id,
    subjectUserId: g.subjectUserId,
    role: g.role ?? null,
    permission: g.permission ?? null,
    scopeId: g.scopeId,
    scopePath: g.scopePath,
    conditions: [...g.conditions],
    startsAt: g.startsAt?.toISOString() ?? null,
    expiresAt: g.expiresAt?.toISOString() ?? null,
    note: g.note ?? null,
    status: g.revokedAt
      ? "revoked"
      : grantStatus(
          {
            startsAt: g.startsAt?.toISOString() ?? null,
            expiresAt: g.expiresAt?.toISOString() ?? null,
          },
          now,
        ),
    createdAt: g.createdAt.toISOString(),
    revokedAt: g.revokedAt?.toISOString() ?? null,
  };
}

export function grantData(g: Grant): GrantData {
  return {
    id: g.id,
    role: g.role ?? null,
    permission: g.permission ?? null,
    scopePath: g.scopePath,
    conditions: [...g.conditions],
    startsAt: g.startsAt?.toISOString() ?? null,
    expiresAt: g.expiresAt?.toISOString() ?? null,
  };
}

export function asIamGrant(
  g: Pick<
    GrantWire,
    | "id"
    | "subjectUserId"
    | "role"
    | "permission"
    | "scopePath"
    | "conditions"
    | "startsAt"
    | "expiresAt"
  >,
): AcademorixGrant {
  const base = {
    id: g.id,
    subjectId: g.subjectUserId,
    scopePath: g.scopePath,
    conditions: g.conditions as AcademorixGrant["conditions"],
    startsAt: g.startsAt,
    expiresAt: g.expiresAt,
  };
  return (
    g.role ? { ...base, role: g.role } : { ...base, permission: g.permission }
  ) as AcademorixGrant;
}

/** Validation problems for a grant before it is stored (unknown role, bad dates, …). */
export function validateGrant(g: GrantWire): string[] {
  // A custom role (ADR 0032) isn't in the catalog; its existence is checked where it is given.
  if (isCustomRole(g.role)) {
    // ADR 0032 §4: a custom role carries no conditions (they would be dropped on resolve).
    if (g.conditions?.length) return ["A custom role can't be limited by conditions"];
    return g.startsAt && g.expiresAt && g.expiresAt <= g.startsAt
      ? ["The end must be after the start"]
      : [];
  }
  // ACA-2767: a role-only permission (`staff.security.reset`) comes only with the owner or admin
  // role, never as a grant of its own (@academorix/iam role-only.ts).
  if (g.permission && isRoleOnlyPermission(g.permission))
    return ["This permission comes only with the owner or admin role"];
  // ACA-2774: the owner-only permission comes only with the owner role (an ownership transfer).
  if (g.permission && isOwnerOnlyPermission(g.permission))
    return ["This permission comes only with the owner role"];
  return academorixIam.validateGrant(asIamGrant(g));
}

/**
 * Authority-only keys (Oversight, ACA-878) a grant would confer: an academy grant may never carry one,
 * neither as its permission nor through a role, whatever the giver holds. Pure.
 */
export function authorityOnlyIn(
  g: Pick<
    GrantWire,
    | "id"
    | "subjectUserId"
    | "role"
    | "permission"
    | "scopePath"
    | "conditions"
    | "startsAt"
    | "expiresAt"
  >,
): string[] {
  if (g.permission && isAuthorityOnlyPermission(g.permission)) return [g.permission];
  if (!g.role || isCustomRole(g.role)) return []; // a custom role can't hold one (custom-roles-core)
  return [...academorixIam.permissionsOf(asIamGrant(g)).keys()].filter(isAuthorityOnlyPermission);
}

/** Restricted permissions a grant would confer unconditionally (the giver must hold them there). */
export function restrictedIn(g: GrantWire): string[] {
  if (isCustomRole(g.role)) return []; // a custom role can't hold a restricted permission
  // Only what the grant confers unconditionally: a coach's on-duty medical read is narrowed by
  // its condition; the DSL role's case access is not.
  const perms = academorixIam.permissionsOf(asIamGrant(g));
  return [...perms.entries()]
    .filter(
      ([p, alts]) =>
        academorixIam.permissions.info(p).restricted && alts.some((a) => a.length === 0),
    )
    .map(([p]) => p);
}

/**
 * Restricted permissions a grant confers once its own conditions are set aside (ACA-2885 B1): what
 * the giver must hold, and what decides whether it gives the safeguarding lead role. A grant's
 * condition (say `own-records`) narrows every permission it confers, so `restrictedIn` would see
 * none, yet it could be removed later; a condition never lowers the bar for giving a role.
 */
export function restrictedConferred(g: GrantWire): string[] {
  return restrictedIn({ ...g, conditions: [] });
}

/**
 * Restricted permissions a change to a grant's conditions would add (ACA-2885 B1): removing a
 * condition from a `dsl`, `owner`, `admin` or `medical` grant would widen it to the restricted
 * role without the checks a new grant runs (who may give it, the round-trip and 90-day rules), so
 * such a change is refused and a new grant is given instead.
 */
export function restrictedWidening(before: GrantWire, after: GrantWire): string[] {
  const had = new Set(restrictedIn(before));
  return restrictedIn(after).filter((p) => !had.has(p));
}

/**
 * Restricted permissions a change to a grant's end would give more time (ACA-2885 B2): moving the
 * end of a `dsl`, `owner`, `admin` or `medical` grant later, or removing it, including on a grant
 * that has already ended (an ended grant is never revoked, so it is still there to change), would
 * give the restricted role again without the checks a new grant runs (who may give it, the
 * round-trip and 90-day rules). Such a change is refused and a new grant is given instead; ending
 * it sooner is allowed. Read with the grant's conditions set aside, as `restrictedConferred`.
 */
export function restrictedExtension(before: GrantWire, after: GrantWire): string[] {
  const end = (iso: string | null): Date | null => (iso ? new Date(iso) : null);
  return extendsInTime(end(before.expiresAt), end(after.expiresAt))
    ? restrictedConferred(before)
    : [];
}

/** Bump (user, tenant)'s grants version; the cached entry stops matching. */
export async function bumpVersion(
  em: EntityManager,
  tenantId: string,
  userId: string,
): Promise<number> {
  const [row] = await em.execute<{ version: string }[]>(
    `INSERT INTO grant_versions (tenant_id, user_id, version) VALUES (?, ?, 1)
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET version = grant_versions.version + 1
     RETURNING version`,
    [tenantId, userId],
  );
  return Number(row!.version);
}

/**
 * A custom-role grant becomes one plain permission grant per permission (same scope and dates);
 * a role that no longer exists resolves to nothing. Other grants pass through.
 */
export function expandCustom(g: GrantData, roles: Map<string, string[]>): GrantData[] {
  if (!isCustomRole(g.role)) return [g];
  return (roles.get(customRoleIdOf(g.role)) ?? []).map((permission) => ({
    id: `${g.id}:${permission}`,
    role: null,
    permission,
    scopePath: g.scopePath,
    conditions: [],
    startsAt: g.startsAt,
    expiresAt: g.expiresAt,
  }));
}

export interface Resolved {
  grants: GrantData[];
  grantedPaths: string[];
  version: number;
}

/**
 * The (user, tenant) grants for AuthData. One PK read of grant_versions per request; the
 * grants themselves come from the cache while its version matches.
 */
export async function resolveGrants(userId: string, tenantId: string): Promise<Resolved> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const v = await em.findOne(GrantVersion, { userId: userId as never });
    const version = v?.version ?? 0;
    let grants: GrantData[] | null = null;
    try {
      const hit = await grantsCache.get({ tenant: tenantId, user: userId });
      if (hit && hit.version === version) grants = JSON.parse(hit.grants) as GrantData[];
    } catch {
      grants = null;
    }
    if (!grants) {
      const rows = await em.find(
        GrantRow,
        { subjectUserId: userId as never, revokedAt: null },
        { orderBy: { scopePath: "asc" }, filters: { scope: false } },
      );
      const roles = new Map<string, string[]>();
      const ids = [
        ...new Set(rows.filter((r) => isCustomRole(r.role)).map((r) => customRoleIdOf(r.role!))),
      ];
      if (ids.length)
        for (const cr of await em.find(CustomRoleRow, { id: { $in: ids as never[] } }))
          roles.set(cr.id, resolvable(cr.permissions));
      // ACA-2774 (defence in depth): a direct grant of an owner-only permission, given before it
      // was refused, confers nothing; it comes only with the owner role.
      grants = rows
        .filter((r) => !(r.permission && isOwnerOnlyPermission(r.permission)))
        .flatMap((r) => expandCustom(grantData(r), roles));
      try {
        await grantsCache.set(
          { tenant: tenantId, user: userId },
          { version, grants: JSON.stringify(grants) },
        );
      } catch {
        // best effort
      }
    }
    const now = new Date();
    // ACA-1372: staff under 18 and volunteers never hold medical, safeguarding or payroll
    // permissions, whatever role they were given. Applied after the cache (the cached grants stay
    // as given), on every request, so an 18th birthday lifts it without a write.
    if (limitedAt({ volunteer: v?.volunteer ?? false, adultOn: v?.adultOn ?? null }, now))
      grants = limitGrantData(grants);
    const grantedPaths = [
      ...new Set(grants.filter((g) => grantStatus(g, now) === "active").map((g) => g.scopePath)),
    ];
    return { grants, grantedPaths, version };
  });
}
