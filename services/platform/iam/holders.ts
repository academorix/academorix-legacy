import {
  ACADEMORIX_PERMISSIONS,
  academorixIam,
  consoleRolesWith,
  type AcademorixPermission,
} from "@academorix/iam";
import { assertLtreePath, withTenant } from "@academorix/db";
import { raw } from "@mikro-orm/core";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { COACH_ROLES } from "../../lib/coach-scope";
import { coded, guard } from "../../lib/errors";
import { GrantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Internal (OPS, 2026-10-03): the console users who hold a permission through a console role,
 * anywhere in the caller's tenant — e.g. who a resolution case can be assigned to
 * (`cases.manage`). Ids and role keys only; the caller resolves names. Active grants only
 * (started, not expired, not revoked). The caller gates who may ask. With `coversPath`, only the
 * grants covering that record: staff push recipients come from the record's scope (spec 054 B5).
 *
 * `includeConditional` adds the coach roles whose grant carries the permission under "own teams"
 * (coach, head coach). Their grants sit on team nodes, and the server reads "their teams" as "rows
 * under a coach grant's path" (`lib/coach-scope.ts`), so such a grant covers a record exactly when
 * it sits at or above the record's path. It therefore needs `coversPath`: without a record, "some
 * team" would name every coach in the academy. Other conditions (own children, self, own records)
 * are never resolved here. Off by default, so no existing caller widens.
 */

/**
 * Coach roles holding `permission` with no condition or only "own teams" — the holders a team-node
 * grant makes real for a record under that team. Pure; in role order (head coach first).
 */
export function ownTeamRolesWith(permission: AcademorixPermission): string[] {
  return academorixIam.roleKeys.filter((k) => {
    if (!COACH_ROLES.includes(k)) return false;
    const alts = academorixIam.roles[k].grants.get(permission);
    return !!alts?.some((conds) => conds.every((c) => c === "own-teams"));
  });
}

export interface PermissionHolderWire {
  userId: string;
  /** The most senior console role the user holds that carries the permission. */
  role: string;
}

export const permissionHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/holders" },
  async (req: {
    permission: string;
    /**
     * Only holders whose grant covers this scope path (the grant sits at or above it): who can
     * act on a record in that scope. Omitted: holders anywhere in the tenant.
     */
    coversPath?: string;
    /**
     * Also coaches whose "own teams" grant covers `coversPath` (required with it). Omitted or
     * false: roles holding the permission outright only.
     */
    includeConditional?: boolean;
  }): Promise<{ holders: PermissionHolderWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const permission = req.permission;
      if (!ACADEMORIX_PERMISSIONS.has(permission))
        throw coded.invalidArgument("iam_unknown_permission", `unknown permission "${permission}"`);
      if (req.includeConditional && !req.coversPath)
        throw coded.invalidArgument(
          "iam_includeconditional_needs_record_coverspath",
          "includeConditional needs the record's coversPath",
        );
      const outright: string[] = consoleRolesWith(permission as AcademorixPermission);
      const roles = req.includeConditional
        ? [
            ...outright,
            ...ownTeamRolesWith(permission as AcademorixPermission).filter(
              (r) => !outright.includes(r),
            ),
          ]
        : outright;
      if (!roles.length) return { holders: [] };
      const covers = req.coversPath ? assertLtreePath(req.coversPath) : null;
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          GrantRow,
          {
            role: { $in: [...roles] },
            revokedAt: null,
            ...(covers
              ? { $and: [{ [raw((al) => `${al}.scope_path @> ?::ltree`, [covers])]: [] }] }
              : {}),
          },
          { filters: { scope: false } },
        ),
      );
      const rank = (r: string | null | undefined) => {
        const i = roles.findIndex((x) => x === r);
        return i < 0 ? roles.length : i;
      };
      const best = new Map<string, string>();
      for (const g of rows) {
        if (g.startsAt && g.startsAt > now) continue;
        if (g.expiresAt && g.expiresAt <= now) continue;
        const prev = best.get(g.subjectUserId);
        if (g.role && (prev === undefined || rank(g.role) < rank(prev)))
          best.set(g.subjectUserId, g.role);
      }
      return { holders: [...best].map(([userId, role]) => ({ userId, role })) };
    }),
);

/** A role's seniority: its place in the role catalogue (owner first); unknown roles last. */
export function roleSeniority(role: string): number {
  const i = (academorixIam.roleKeys as readonly string[]).indexOf(role);
  return i < 0 ? Number.MAX_SAFE_INTEGER : i;
}

/**
 * Internal (C3, 2026-10-14): the users holding an active role grant AT or UNDER a scope path
 * (a branch page's staff). Grants above the path (an owner at the root) are not listed. Ids and
 * role keys only; tenancy joins names. Tenant from AuthData; RLS scopes the read. A user with
 * several grants there comes back once, with their most senior role (a coach who is also a head
 * coach is the head coach), whatever order the rows are read in.
 */
export const pathHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/path-holders" },
  async (req: { scopePath: string }): Promise<{ holders: PermissionHolderWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const path = assertLtreePath(req.scopePath);
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          GrantRow,
          {
            revokedAt: null,
            role: { $ne: null },
            $and: [{ [raw((al) => `${al}.scope_path <@ ?::ltree`, [path])]: [] }],
          },
          { filters: { scope: false } },
        ),
      );
      const best = new Map<string, string>();
      for (const g of rows) {
        if (g.startsAt && g.startsAt > now) continue;
        if (g.expiresAt && g.expiresAt <= now) continue;
        const prev = best.get(g.subjectUserId);
        if (g.role && (prev === undefined || roleSeniority(g.role) < roleSeniority(prev)))
          best.set(g.subjectUserId, g.role);
      }
      return { holders: [...best].map(([userId, role]) => ({ userId, role })) };
    }),
);
