import { ACADEMORIX_PERMISSIONS, consoleRolesWith } from "@academorix/iam";
<<<<<<< HEAD
import { assertLtreePath, withTenant } from "@academorix/db";
import { raw } from "@mikro-orm/core";
=======
import { assertLtreePath, fromPublicId, toPublicId, withTenant } from "@academorix/db";
>>>>>>> run/integration
import { api, APIError } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { GrantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Internal (OPS, 2026-10-03): the console users who hold a permission through a console role,
 * anywhere in the caller's tenant — e.g. who a resolution case can be assigned to
 * (`cases.manage`). Ids and role keys only; the caller resolves names. Active grants only
 * (started, not expired, not revoked). The caller gates who may ask.
 */

export interface PermissionHolderWire {
  userId: string;
  /** The most senior console role the user holds that carries the permission. */
  role: string;
}

export const permissionHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/holders" },
  async (req: { permission: string }): Promise<{ holders: PermissionHolderWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const permission = req.permission;
      if (!ACADEMORIX_PERMISSIONS.has(permission))
        throw APIError.invalidArgument(`unknown permission "${permission}"`);
      const roles = consoleRolesWith(permission);
      if (!roles.length) return { holders: [] };
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          GrantRow,
          { role: { $in: [...roles] }, revokedAt: null },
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

/**
 * Internal (C3, 2026-10-14): the users holding an active role grant AT or UNDER a scope path
 * (a branch page's staff). Grants above the path (an owner at the root) are not listed. Ids and
 * role keys only; tenancy joins names. Tenant from AuthData; RLS scopes the read.
 */
export const pathHolders = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/path-holders" },
  async (req: { scopePath: string }): Promise<{ holders: PermissionHolderWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const path = assertLtreePath(req.scopePath);
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
<<<<<<< HEAD
        em.find(
          GrantRow,
          {
            revokedAt: null,
            role: { $ne: null },
            $and: [{ [raw((al) => `${al}.scope_path <@ ?::ltree`, [path])]: [] }],
          },
          { filters: { scope: false } },
=======
        em.execute<
          { subject_user_id: string; role: string; starts_at: Date | null; expires_at: Date | null }[]
        >(
          `SELECT subject_user_id::text AS subject_user_id, role, starts_at, expires_at
             FROM grants
            WHERE tenant_id = ?::uuid AND revoked_at IS NULL AND role IS NOT NULL
              AND scope_path <@ ?::ltree
            ORDER BY created_at`,
          [fromPublicId("tenant", a.tenantID), path],
>>>>>>> run/integration
        ),
      );
      const best = new Map<string, string>();
      for (const g of rows) {
<<<<<<< HEAD
        if (g.startsAt && g.startsAt > now) continue;
        if (g.expiresAt && g.expiresAt <= now) continue;
        if (g.role && !best.has(g.subjectUserId)) best.set(g.subjectUserId, g.role);
=======
        if (g.starts_at && new Date(g.starts_at) > now) continue;
        if (g.expires_at && new Date(g.expires_at) <= now) continue;
        const userId = toPublicId("user", g.subject_user_id);
        if (!best.has(userId)) best.set(userId, g.role);
>>>>>>> run/integration
      }
      return { holders: [...best].map(([userId, role]) => ({ userId, role })) };
    }),
);
