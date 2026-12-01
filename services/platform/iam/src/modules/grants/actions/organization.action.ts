import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { recordAudit } from "../../iam/functions/audit-publish.function";
import { GrantRow, type Grant } from "../../../database/entities/entities";
import { publishGrantChangesSoon, stageGrantChange } from "./grant-outbox";
import { assertStaffLoginRoom } from "./founder.action";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";

/*
 * Organization roles layered on per-academy grants (BL 2.12). tenancy owns the organization
 * (`account_members`) and decides who holds which organization role and which academies it
 * reaches; for every academy in reach it calls `syncOrganizationGrant` here, bound by AuthData
 * it builds for THAT academy (the acting user's id), so RLS stays per academy.
 *
 *   role set   → exactly one active grant of that role on the academy root, tagged
 *                `origin_account_id`; other grants with the same origin for the member are
 *                revoked (a role change). The plan's staff-login limit applies.
 *   role null  → every active grant with that origin for the member is revoked.
 *
 * Grants the academy gave directly (origin null) are never touched. Internal only: the caller
 * (tenancy) has already checked the organization role of whoever acts.
 */

const ORG_ROLES = new Set(["owner", "admin", "viewer"]);

interface SyncRequest {
  /** The member (`usr_…`). */
  subjectUserId: string;
  /** The organization (`acc_…`) — the tag on the grant. */
  accountId: string;
  /** owner | admin | viewer, or null to take the organization's access away. */
  role: string | null;
}

export interface SyncOrganizationGrantWire {
  /** given | kept | revoked | none */
  outcome: "given" | "kept" | "revoked" | "none";
  grantId: string | null;
  /**
   * ACA-2773: how many live grants (not revoked, not expired) the member still holds in this
   * academy after the change, whatever gave them. Zero after a `null` role means the organization
   * was their only way in: tenancy then ends their academy access (identity.endAcademyAccess).
   */
  remaining: number;
}

export const syncOrganizationGrant = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/iam/organization-grant",
    tags: ["writes-as-caller"],
  },
  async (req: SyncRequest): Promise<SyncOrganizationGrantWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.subjectUserId);
      fromPublicId("account", req.accountId);
      if (req.role !== null && !ORG_ROLES.has(req.role))
        throw coded.invalidArgument("iam_unknown_organization_role", "unknown organization role");
      const root = await tenancy.rootScope();
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const mine = await em.find(
          GrantRow,
          {
            subjectUserId: req.subjectUserId as never,
            originAccountId: req.accountId as never,
            revokedAt: null,
          },
          { filters: { scope: false } },
        );
        const keep =
          req.role === null
            ? undefined
            : mine.find((g) => g.role === req.role && g.scopeId === root.id);
        const now = new Date();
        const revoked: Grant[] = [];
        for (const g of mine) {
          if (g === keep) continue;
          g.revokedAt = now;
          g.revokedBy = a.userID as never;
          g.updatedAt = now;
          revoked.push(g);
        }
        let given: Grant | null = null;
        if (req.role !== null && !keep) {
          // The academy's plan caps who can sign in to the console; an organization role is a login.
          await assertStaffLoginRoom(em, req.role, req.subjectUserId);
          given = em.create(GrantRow, {
            id: newPublicId("grant"),
            tenantId: a.tenantID as never,
            scopeId: root.id as never,
            scopePath: root.path,
            subjectUserId: req.subjectUserId as never,
            role: req.role,
            permission: null,
            conditions: [],
            startsAt: null,
            expiresAt: null,
            note: `Organization ${req.role}`,
            createdBy: a.userID as never,
            createdAt: now,
            updatedAt: now,
            revokedAt: null,
            revokedBy: null,
            originAccountId: req.accountId as never,
          });
        }
        if (revoked.length || given) {
          await em.flush();
          await bumpVersion(
            em,
            fromPublicId("tenant", a.tenantID),
            fromPublicId("user", req.subjectUserId),
          );
          // ACA-2929: the events commit with the grants (iam's outbox), published just below.
          for (const g of revoked) await stageGrantChange(em, a.tenantID, "revoked", g);
          if (given) await stageGrantChange(em, a.tenantID, "given", given);
        }
        const [left] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM grants
            WHERE tenant_id = ?::uuid AND subject_user_id = ?::uuid AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > now())`,
          [fromPublicId("tenant", a.tenantID), fromPublicId("user", req.subjectUserId)],
        );
        return { keep, revoked, given, remaining: left?.n ?? 0 };
      });
      if (out.revoked.length || out.given) await publishGrantChangesSoon(a.tenantID);

      for (const g of out.revoked) {
        await recordAudit(a, a.tenantID, {
          action: "grant.revoked",
          scopePath: g.scopePath,
          target: { type: "grant", id: g.id, label: g.role ?? null },
          changes: [{ field: "revokedAt", after: g.revokedAt!.toISOString(), class: "public" }],
          reason: "Organization role changed",
          dedupeKey: `grant.revoked:${g.id}`,
        });
      }
      if (out.given) {
        const g = out.given;
        await recordAudit(a, a.tenantID, {
          action: "grant.given",
          scopePath: g.scopePath,
          target: { type: "grant", id: g.id, label: g.role ?? null },
          changes: [
            { field: "subjectUserId", after: g.subjectUserId, class: "internal" },
            { field: "role", after: g.role, class: "public" },
            { field: "scopePath", after: g.scopePath, class: "public" },
          ],
          reason: `Organization ${g.role}`,
        });
        return { outcome: "given", grantId: g.id, remaining: out.remaining };
      }
      if (out.keep) return { outcome: "kept", grantId: out.keep.id, remaining: out.remaining };
      return {
        outcome: out.revoked.length ? "revoked" : "none",
        grantId: null,
        remaining: out.remaining,
      };
    }),
);

/**
 * The users holding an active `owner` grant on the caller's academy root (ids only). tenancy's
 * organization backfill makes them owners of an organization that has no members yet — the
 * academies that existed before organizations had members.
 */
export const rootOwners = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/root-owners" },
  async (): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const root = await tenancy.rootScope();
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          GrantRow,
          { role: "owner", scopeId: root.id as never, revokedAt: null },
          { filters: { scope: false } },
        ),
      );
      const ids = rows
        .filter((g) => (!g.startsAt || g.startsAt <= now) && (!g.expiresAt || g.expiresAt > now))
        .map((g) => g.subjectUserId as string);
      return { userIds: [...new Set(ids)] };
    }),
);

/** Roles the ops console lists next to an academy's owners. */
export const OPS_STAFF_ROLES = ["admin", "finance"] as const;

/**
 * The users holding an active `admin` or `finance` grant anywhere in the caller's academy, one
 * entry per user and role (ids and role words only). The ops console shows them next to the
 * owners; names come from identity, masked addresses are made by the caller.
 */
export const opsStaffRoles = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/ops-staff-roles" },
  async (): Promise<{ members: { userId: string; role: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const now = new Date();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          GrantRow,
          { role: { $in: [...OPS_STAFF_ROLES] }, revokedAt: null },
          { filters: { scope: false } },
        ),
      );
      const seen = new Set<string>();
      const members: { userId: string; role: string }[] = [];
      for (const g of rows) {
        if ((g.startsAt && g.startsAt > now) || (g.expiresAt && g.expiresAt <= now)) continue;
        const key = `${g.subjectUserId as string}:${g.role}`;
        if (seen.has(key)) continue;
        seen.add(key);
        members.push({ userId: g.subjectUserId as string, role: g.role as string });
      }
      return { members };
    }),
);
