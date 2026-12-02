import { reachProblem, type OrgReach } from "@academorix/domain";
import { tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded, guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { AccountMemberRow, TenantRow } from "../../../database/entities/entities";
import { applyMemberAccess } from "../../org/services/org-access.service";
import { getOrm } from "../../../database/orm";

/*
 * Single sign-on and SCIM for an organization (sign-in by realm, step d): identity maps the
 * company's directory groups to an organization role and calls this to make it so. The role
 * materialises exactly as an owner-made change does (ADR 0030: per-academy grants tagged with the
 * organization), so nothing new reaches inside an academy.
 *
 * Rules: single sign-on gives `admin` or `viewer` only, never `owner`. It changes or removes only
 * members it made itself (`source = 'sso'`): a member an owner added keeps the role and reach the
 * owner chose (never widened or removed by the directory). `role: null` (a leaver, or no group
 * gives a role any more) removes an SSO-made member, access first, then the row. Internal only: identity calls it after verifying the provider's answer.
 */

interface SyncRequest {
  /** acc_… */
  accountId: string;
  /** usr_… */
  userId: string;
  role: "admin" | "viewer" | null;
  /** Academies in reach (ten_…); null = every academy. */
  academyIds: string[] | null;
}

export const syncSsoOrganizationMember = api(
  { expose: false, method: "POST", path: "/internal/tenancy/sso-organization-member" },
  async (req: SyncRequest): Promise<{ role: string | null; changed: boolean }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId) || !tryFromPublicId("user", req.userId))
        throw coded.notFound("tenancy_not_found", "organization not found");
      if (req.role !== null && req.role !== "admin" && req.role !== "viewer")
        throw coded.invalidArgument("tenancy_invalid_argument", "admin or viewer");
      const orm = await getOrm();
      const all = (
        await withGlobal(orm, (em) =>
          em.find(TenantRow, { accountId: req.accountId as never }, { fields: ["id"] }),
        )
      ).map((t) => t.id as string);
      const reach: OrgReach | null = req.role
        ? { role: req.role, academyIds: req.academyIds ? [...req.academyIds] : null }
        : null;
      if (reach) {
        const bad = reachProblem(reach, all);
        if (bad) throw coded.invalidArgument("tenancy_invalid_argument", bad);
      }
      const actor = authAs({ tenantID: null, userID: req.userId, name: "Single sign-on" });
      const row = await withGlobal(orm, (em) =>
        em.findOne(AccountMemberRow, { accountId: req.accountId as never, userId: req.userId }),
      );
      // A member an owner added (or an owner) is theirs to change, never the directory's.
      if (row && row.source !== "sso") return { role: row.role, changed: false };
      if (!reach) {
        if (!row) return { role: null, changed: false };
        // Access first, then the row: a failure halfway is retried with the row still there.
        await applyMemberAccess(actor, req.accountId, req.userId, null, "deprovisioned");
        await withGlobal(orm, async (em) => {
          const r = await em.findOne(AccountMemberRow, {
            accountId: req.accountId as never,
            userId: req.userId,
            source: "sso",
          });
          if (r) {
            em.remove(r);
            await em.flush();
          }
        });
        info("organization member removed by single sign-on", { accountId: req.accountId });
        return { role: null, changed: true };
      }
      const same =
        !!row &&
        row.role === reach.role &&
        JSON.stringify(row.academyIds ?? null) === JSON.stringify(reach.academyIds);
      const now = new Date();
      if (!same)
        await withGlobal(orm, async (em) => {
          const r = await em.findOne(AccountMemberRow, {
            accountId: req.accountId as never,
            userId: req.userId,
          });
          if (r) {
            if (r.source !== "sso") return;
            r.role = reach.role;
            r.academyIds = reach.academyIds ? [...reach.academyIds] : null;
            r.updatedAt = now;
          } else
            em.create(AccountMemberRow, {
              accountId: req.accountId as never,
              userId: req.userId,
              role: reach.role,
              academyIds: reach.academyIds ? [...reach.academyIds] : null,
              addedBy: null,
              source: "sso",
              createdAt: now,
              updatedAt: now,
            });
          await em.flush();
        });
      // Every time (idempotent), so a failure after the row changed heals on the next call.
      await applyMemberAccess(actor, req.accountId, req.userId, reach, "deprovisioned");
      if (!same)
        info("organization member synced by single sign-on", {
          accountId: req.accountId,
          role: reach.role,
        });
      const outcome = { role: reach.role as string | null, changed: !same };
      return outcome;
    }),
);
