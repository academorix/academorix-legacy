import { ACADEMORIX_PERMISSIONS, consoleRolesWith } from "@academorix/iam";
import { withTenant } from "@academorix/db";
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
