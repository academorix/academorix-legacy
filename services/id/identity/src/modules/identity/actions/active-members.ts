/**
 * @file active-members.ts
 * @description Internal (ACA-2885): which of these users are ACTIVE members of the CALLER's academy,
 * with their display name. iam's safeguarding-lead drawer lists candidates from this answer, so a
 * member who was removed (membership no longer `active`) is never offered even while a grant of
 * theirs is still in force. Identity's `memberships` is the source of truth for who belongs to an
 * academy; iam only adds whether they hold a staff role.
 *
 * Purpose: one batched membership answer for a list of user ids, inside the caller's academy.
 * Boundary: internal only (`expose: false`); the tenant comes from AuthData, never the request; a
 * user id outside the academy, or with a suspended / left / pending membership, is simply absent
 * (no cross-tenant lookup, no existence leak). Names only: never an email or a phone number.
 * Runtime: Encore service (identity).
 * Governing contract: Linear ACA-2885; AGENTS.md rule 10.
 */
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import { getOrm } from "../../../database/orm";

/** At most this many ids are answered per call (an academy's staff list is far smaller). */
export const ACTIVE_MEMBERS_MAX = 500;

/** One active member of the caller's academy. */
export interface ActiveMemberWire {
  userId: string;
  name: string;
}

export const activeMembers = api(
  { expose: false, auth: true, method: "POST", path: "/internal/identity/active-members" },
  async (req: { userIds: string[] }): Promise<{ members: ActiveMemberWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds)]
        .slice(0, ACTIVE_MEMBERS_MAX)
        .map((id) => fromPublicId("user", id));
      if (ids.length === 0) return { members: [] };
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ id: string; name: string }[]>(
          `SELECT u.id AS id, u.name AS name
             FROM "user" u
            WHERE u.id = ANY(?::text[])
              AND EXISTS (SELECT 1 FROM memberships m
                           WHERE m.tenant_id = ?::uuid AND m.user_id::text = u.id
                             AND m.status = 'active')`,
          [`{${ids.join(",")}}`, tenantUuid],
        ),
      );
      return { members: rows.map((r) => ({ userId: toPublicId("user", r.id), name: r.name })) };
    }),
);
