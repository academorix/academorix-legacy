import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { assertPlanRoom } from "#lib/plan-limits";
import { recordAudit } from "../../iam/functions/audit-publish.function";
import { GrantRow } from "../../../database/entities/entities";
import { publishGrantChangesSoon, stageGrantChange } from "./grant-outbox";
import { bumpVersion, grantWire, type GrantWire } from "../services/grants.service";
import { getOrm } from "../../../database/orm";

/*
 * The founder's owner grant (self-serve sign-up) and the plan's staff-login limit.
 *
 * `grantFounder` is the ONE way a grant is made without a granter: it gives `owner` on the root
 * to the caller, and only while the academy has no grants at all — i.e. straight after
 * tenancy's `createAcademy` provisioned it. Anything later is `failed_precondition`. Internal;
 * tenant and user come from AuthData (tenancy calls it with the founder's own identity bound to
 * the new tenant — never from a body).
 */

/** Roles that are not a staff login (families and athletes use the apps). */
const NON_STAFF_ROLES = new Set(["guardian", "parent_guardian", "athlete"]);

export const isStaffRole = (role: string | null): boolean => !!role && !NON_STAFF_ROLES.has(role);

/** Distinct users holding an active staff role grant in the tenant `em` is bound to. */
export async function staffLoginUserIds(em: EntityManager): Promise<Set<string>> {
  const now = new Date();
  const rows = await em.find(GrantRow, { revokedAt: null, role: { $ne: null } });
  return new Set(
    rows
      .filter((g) => isStaffRole(g.role ?? null) && (!g.expiresAt || g.expiresAt > now))
      .map((g) => g.subjectUserId as string),
  );
}

/** Staff logins counted against the plan, for tenancy's plan usage (internal; tenant from AuthData). */
export const staffLoginUsage = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/staff-login-usage" },
  async (): Promise<{ staffLogins: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => ({
        staffLogins: (await staffLoginUserIds(em)).size,
      }));
    }),
);

/** Coach invites open / accepted (go-live readiness; tenant from AuthData). */
export const coachInviteCounts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/coach-invite-counts" },
  async (): Promise<{ pending: number; accepted: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const [r] = await em.execute<{ pending: number; accepted: number }[]>(
          `SELECT count(*) FILTER (WHERE status = 'pending' AND expires_at > now())::int AS pending,
                  count(*) FILTER (WHERE status = 'accepted')::int AS accepted
             FROM staff_invites
            WHERE tenant_id = ?::uuid AND role IN ('coach', 'head_coach')`,
          [fromPublicId("tenant", a.tenantID)],
        );
        return { pending: r?.pending ?? 0, accepted: r?.accepted ?? 0 };
      });
    }),
);

/**
 * Refuse (upgrade prompt) when giving `role` to `userId` would add a staff login past the
 * academy's plan. A user who already signs in to the console never counts twice.
 */
export async function assertStaffLoginRoom(
  em: EntityManager,
  role: string | null,
  userId: string,
): Promise<void> {
  if (!isStaffRole(role)) return;
  const { plan, status } = await tenancy.planLimits();
  if (!plan) return;
  const logins = await staffLoginUserIds(em);
  if (logins.has(userId)) return;
  assertPlanRoom(plan, "staffLogins", logins.size, 1, status);
}

export const grantFounder = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/iam/founder",
    tags: ["writes-as-caller"],
  },
  async (): Promise<GrantWire> =>
    guard(async () => {
      const a = tenantCaller();
      const root = await tenancy.rootScope();
      const orm = await getOrm();
      const g = await withTenant(orm, a, async (em) => {
        const existing = await em.find(GrantRow, {});
        const mine = existing.find(
          (x) => x.subjectUserId === a.userID && x.role === "owner" && x.scopeId === root.id,
        );
        if (mine) return { row: mine, created: false };
        if (existing.length > 0)
          throw coded.failedPrecondition(
            "iam_this_academy_already_has_members",
            "this academy already has members",
          );
        const now = new Date();
        const row = em.create(GrantRow, {
          id: newPublicId("grant"),
          tenantId: a.tenantID as never,
          scopeId: root.id as never,
          scopePath: root.path,
          subjectUserId: a.userID as never,
          role: "owner",
          permission: null,
          conditions: [],
          startsAt: null,
          expiresAt: null,
          note: "Founder (self-serve sign-up)",
          createdBy: a.userID as never,
          createdAt: now,
          updatedAt: now,
          revokedAt: null,
          revokedBy: null,
        });
        await em.flush();
        await bumpVersion(em, fromPublicId("tenant", a.tenantID), fromPublicId("user", a.userID));
        // ACA-2929: the event commits with the grant (iam's outbox), published just below.
        await stageGrantChange(em, a.tenantID, "given", row);
        return { row, created: true };
      });
      if (g.created) await publishGrantChangesSoon(a.tenantID);
      if (g.created) {
        await recordAudit(a, a.tenantID, {
          action: "grant.given",
          scopePath: g.row.scopePath,
          target: { type: "grant", id: g.row.id, label: "owner" },
          changes: [
            { field: "subjectUserId", after: g.row.subjectUserId, class: "internal" },
            { field: "role", after: "owner", class: "public" },
            { field: "scopePath", after: g.row.scopePath, class: "public" },
          ],
          reason: "Founder (self-serve sign-up)",
        });
      }
      return grantWire(g.row);
    }),
);
