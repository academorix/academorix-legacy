import { academorixIam, grantStatus, type AcademorixGrant } from "@academorix/access";
import { withTenant } from "../../lib/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { GrantData } from "../../lib/auth-data";
import { grantsCache } from "./cache";
import { GrantRow, GrantVersion, type Grant } from "./entities";
import { getOrm } from "./orm";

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
  return academorixIam.validateGrant(asIamGrant(g));
}

/** Restricted permissions a grant would confer unconditionally (the giver must hold them there). */
export function restrictedIn(g: GrantWire): string[] {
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
      grants = rows.map(grantData);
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
    const grantedPaths = [
      ...new Set(grants.filter((g) => grantStatus(g, now) === "active").map((g) => g.scopePath)),
    ];
    return { grants, grantedPaths, version };
  });
}
