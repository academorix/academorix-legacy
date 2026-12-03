import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { AcademorixPermission } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireStepUpFor } from "#lib/step-up-policy";
import { recordAudit } from "../../iam/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  customRoleKey,
  expandGroups,
  validateCustomRole,
  type CustomRoleInput,
} from "../functions/custom-roles-core.function";
import { CustomRoleRow, type CustomRole } from "../../../database/entities/entities";
import { bumpVersion } from "../../grants/services/grants.service";
import { stepUpReaders } from "../../grants/services/step-up-readers.service";
import { roleChangeAct } from "../../grants/functions/step-up-role-act.function";
import { assertCustomRoleEditKeepsGuestsOut } from "../../grants/actions/org-guest-grants";
import { getOrm } from "../../../database/orm";
import type { ActionContext } from "../../../../../service-kit/kit/action";

export interface CustomRoleWire {
  id: string;
  name: string;
  description: string | null;
  groups: Record<string, string>;
  permissions: string[];
  /** People holding it now (active grants). */
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

const wire = (r: CustomRole, memberCount: number): CustomRoleWire => ({
  id: r.id,
  name: r.name,
  description: r.description ?? null,
  groups: { ...r.groups },
  permissions: [...r.permissions],
  memberCount,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** Holders per role key, from active grants. */
async function holderCounts(em: EntityManager, tenantId: string): Promise<Map<string, number>> {
  const rows = await em.execute<{ role: string; n: number }[]>(
    `SELECT role, count(DISTINCT subject_user_id)::int AS n FROM grants
      WHERE tenant_id = ?::uuid AND revoked_at IS NULL AND role LIKE 'custom:%' GROUP BY role`,
    [fromPublicId("tenant", tenantId)],
  );
  return new Map(rows.map((r) => [r.role, r.n]));
}

/** The author can't give what they don't hold: every permission must be held at `path`. */
export function refuseAbove(a: AuthData, permissions: readonly string[], path: string): void {
  const over = permissions.filter((p) => !can(a, p as AcademorixPermission, path));
  if (over.length)
    throw coded.permissionDenied(
      "iam_you_can_only_give_access_you",
      `You can only give access you hold yourself here; you don't hold ${over[0]}`,
    );
}

/** The body of `listCustomRoles`: the generated wrapper does the session, the permission, the transaction. */
export async function listCustomRolesHandler({
  a,
  em,
}: ActionContext): Promise<{ items: CustomRoleWire[] }> {
  const rows = await em.find(CustomRoleRow, {}, { orderBy: { name: "asc" } });
  const counts = await holderCounts(em, a.tenantID);
  return { items: rows.map((r) => wire(r, counts.get(customRoleKey(r.id)) ?? 0)) };
}

interface CreateRequest extends CustomRoleInput {
  idempotencyKey: Header<"Idempotency-Key">;
}

/** `POST /iam/custom-roles` — define a role. `iam.grants.manage` at the academy root. */
export const createCustomRole = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/iam/custom-roles" },
  async (req: CreateRequest): Promise<CustomRoleWire> =>
    guard(async () => {
      const a = tenantCaller();
      // Authorise before the helper (C-37): a replay never runs the callback.
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      const problems = validateCustomRole(req);
      if (problems.length) throw coded.invalidArgument("iam_invalid_argument", problems[0]!);
      const permissions = expandGroups(req.groups);
      refuseAbove(a, permissions, root.path);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createCustomRole",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const name = req.name.trim();
          const row = await withTenant(orm, a, async (em) => {
            const dup = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM custom_roles WHERE tenant_id = ?::uuid AND lower(name) = lower(?)`,
              [fromPublicId("tenant", a.tenantID), name],
            );
            if ((dup[0]?.n ?? 0) > 0)
              throw coded.alreadyExists(
                "iam_role_with_that_name_already_exists",
                "A role with that name already exists",
              );
            const r = em.create(CustomRoleRow, {
              id: newPublicId("customRole"),
              tenantId: a.tenantID as never,
              name,
              description: req.description?.trim() || null,
              groups: { ...req.groups },
              permissions,
              createdBy: a.userID as never,
              updatedBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return r;
          });
          await recordAudit(a, a.tenantID, {
            action: "custom_role.created",
            scopePath: root.path,
            target: { type: "custom_role", id: row.id, label: row.name },
            changes: [
              { field: "groups", after: row.groups, class: "public" },
              { field: "permissions", after: permissions.length, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return wire(row, 0);
        },
      );
    }),
);

interface UpdateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  name?: string;
  description?: string | null;
  groups?: Record<string, string>;
}

/**
 * `PATCH /iam/custom-roles/:id` — rename or change a role; holders get the change at once. Refused
 * (`iam_guest_cannot_hold_role`) when the change would give a guest of the academy's strict
 * organization a role they may not hold.
 */
export const updateCustomRole = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/iam/custom-roles/:id" },
  async (req: UpdateRequest): Promise<CustomRoleWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("customRole", req.id);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      // ACA-3565 (f3 review): an edit changes every holder's reach at once, so it is a role
      // change: "Confirm it's you" when the academy chose so (after the permission check). An
      // edit whose permissions can do an always-asked act is always asked (CTO 3 Dec).
      await requireStepUpFor(
        a,
        req.groups
          ? roleChangeAct({
              role: customRoleKey(req.id),
              customPermissions: expandGroups(req.groups),
            })
          : "roleChange",
        stepUpReaders(a.tenantID),
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateCustomRole",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the row's own existence, and
          // the editor's hold on newly added permissions is checked against the locked row.
          const orm = await getOrm();
          const { r, before, count } = await withTenant(orm, a, async (em) => {
            const roleRow = await em.findOne(CustomRoleRow, { id: req.id as never });
            if (!roleRow) throw coded.notFound("iam_role_not_found", "role not found");
            const beforeInner = {
              name: roleRow.name,
              groups: { ...roleRow.groups },
              n: roleRow.permissions.length,
            };
            const next: CustomRoleInput = {
              name: req.name ?? roleRow.name,
              description: req.description !== undefined ? req.description : roleRow.description,
              groups: req.groups ?? roleRow.groups,
            };
            const problems = validateCustomRole(next);
            if (problems.length) throw coded.invalidArgument("iam_invalid_argument", problems[0]!);
            const permissions = expandGroups(next.groups);
            const added = permissions.filter((p) => !roleRow.permissions.includes(p));
            // Only what is newly added must be held by the editor.
            refuseAbove(a, added, root.path);
            // CTO ruling c (auth realm r3): an edit is a grant to every holder at once. One that
            // makes the role forbidden to guests is refused while a holder is a guest of the
            // academy's strict organization (org-guest-grants.ts), so no live session keeps a
            // role its holder may not have.
            if (added.length > 0) {
              const current = await em.execute<{ u: string }[]>(
                `SELECT DISTINCT subject_user_id::text AS u FROM grants
                  WHERE tenant_id = ?::uuid AND role = ? AND revoked_at IS NULL
                    AND subject_user_id IS NOT NULL`,
                [fromPublicId("tenant", a.tenantID), customRoleKey(roleRow.id)],
              );
              await assertCustomRoleEditKeepsGuestsOut(
                a.tenantID,
                current.map((h) => toPublicId("user", h.u)),
                permissions,
              );
            }
            const name = next.name.trim();
            if (name.toLowerCase() !== roleRow.name.toLowerCase()) {
              const dup = await em.execute<{ n: number }[]>(
                `SELECT count(*)::int AS n FROM custom_roles WHERE tenant_id = ?::uuid AND lower(name) = lower(?) AND id <> ?::uuid`,
                [fromPublicId("tenant", a.tenantID), name, fromPublicId("customRole", roleRow.id)],
              );
              if ((dup[0]?.n ?? 0) > 0)
                throw coded.alreadyExists(
                  "iam_role_with_that_name_already_exists",
                  "A role with that name already exists",
                );
            }
            roleRow.name = name;
            roleRow.description = next.description?.trim() || null;
            roleRow.groups = { ...next.groups };
            roleRow.permissions = permissions;
            roleRow.updatedBy = a.userID as never;
            roleRow.updatedAt = new Date();
            await em.flush();
            // Holders' cached grants must be re-expanded.
            const holders = await em.execute<{ u: string }[]>(
              `SELECT DISTINCT subject_user_id::text AS u FROM grants
                WHERE tenant_id = ?::uuid AND role = ? AND revoked_at IS NULL`,
              [fromPublicId("tenant", a.tenantID), customRoleKey(roleRow.id)],
            );
            for (const h of holders) await bumpVersion(em, fromPublicId("tenant", a.tenantID), h.u);
            return { r: roleRow, before: beforeInner, count: holders.length };
          });
          await recordAudit(a, a.tenantID, {
            action: "custom_role.changed",
            scopePath: root.path,
            target: { type: "custom_role", id: r.id, label: r.name },
            changes: [
              { field: "name", before: before.name, after: r.name, class: "public" },
              { field: "groups", before: before.groups, after: r.groups, class: "public" },
              {
                field: "permissions",
                before: before.n,
                after: r.permissions.length,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return wire(r, count);
        },
      );
    }),
);

/** `DELETE /iam/custom-roles/:id` — refused while anyone holds it or an invite carries it. */
export const deleteCustomRole = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/iam/custom-roles/:id" },
  async ({ id }: { id: string }): Promise<{ deleted: true }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("customRole", id);
      const root = await tenancy.rootScope();
      requirePermission(a, "iam.grants.manage", root.path);
      const orm = await getOrm();
      const gone = await withTenant(orm, a, async (em) => {
        const r = await em.findOne(CustomRoleRow, { id: id as never });
        if (!r) throw coded.notFound("iam_role_not_found", "role not found");
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const key = customRoleKey(r.id);
        const held = await em.execute<{ n: number }[]>(
          `SELECT count(DISTINCT subject_user_id)::int AS n FROM grants
            WHERE tenant_id = ?::uuid AND role = ? AND revoked_at IS NULL`,
          [tenantUuid, key],
        );
        const invited = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM staff_invites
            WHERE tenant_id = ?::uuid AND role = ? AND status = 'pending' AND expires_at > now()`,
          [tenantUuid, key],
        );
        const n = (held[0]?.n ?? 0) + (invited[0]?.n ?? 0);
        if (n > 0)
          throw coded.failedPrecondition(
            "iam_this_role_or_open_invite",
            `${n} ${n === 1 ? "person has" : "people have"} this role or an open invite for it. Move them to another role first.`,
          );
        const snapshot = { id: r.id, name: r.name, n: r.permissions.length };
        em.remove(r);
        await em.flush();
        return snapshot;
      });
      await recordAudit(a, a.tenantID, {
        action: "custom_role.deleted",
        scopePath: root.path,
        target: { type: "custom_role", id: gone.id, label: gone.name },
        changes: [{ field: "permissions", before: gone.n, class: "public" }],
        dedupeKey: `custom_role.deleted:${gone.id}`,
      });
      return { deleted: true };
    }),
);

/** For grants / invites: the role, or `not_found` (also for another academy's role). */
export async function loadCustomRole(
  a: AuthData & { tenantID: string },
  publicId: string,
): Promise<{ id: string; name: string; permissions: string[] }> {
  fromPublicId("customRole", publicId);
  const orm = await getOrm();
  const r = await withTenant(orm, a, (em) => em.findOne(CustomRoleRow, { id: publicId as never }));
  if (!r) throw coded.notFound("iam_that_role_does_not_exist", "That role doesn't exist");
  return { id: r.id, name: r.name, permissions: [...r.permissions] };
}
