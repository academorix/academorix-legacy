import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import type { StaffTransferCompletedV1 } from "../../../../../tenancy/src/infra/topics";
import { COACH_ROLES } from "#lib/coach-scope";
import { systemAuditMessage } from "#lib/system-audit";
import { GrantRow, type Grant } from "../../../database/entities/entities";
import { publishGrantChangesSoon, stageGrantChange } from "../actions/grant-outbox";
import { bumpVersion } from "./grants.service";
import { getOrm } from "../../../database/orm";

/*
 * iam follows `tenancy.staff-transfer-completed` v1 (ACA-448, row 2.13 / G.1): when a staff
 * member moves branch, their coach grants follow them.
 *
 *   coach-role grant on the branch they left           → revoked, and the same role is given on
 *                                                          the new branch (once per role);
 *   coach-role grant on a node inside the old branch   → revoked (a team there is no longer
 *                                                          theirs; the team page's sync agrees);
 *   anything else (other roles, other branches, grants an organization role materialises)
 *                                                       → left alone.
 *
 * Idempotent without a ledger: only grants that existed when the transfer completed
 * (`created_at <= completedAt`) are revoked, and a role already held on the new branch is not
 * given twice, so a redelivery finds nothing left to do and never touches a later grant.
 */

const SYSTEM = "Staff transfers";
export const STAFF_TRANSFER_NOTE = "Moved with a staff transfer";

/** What to do with the old grants: revoke all; re-give the roles held on the branch node itself. */
export function planTransferGrants(
  old: readonly Pick<Grant, "id" | "scopeId" | "role">[],
  fromBranchScopeId: string,
  heldOnTarget: readonly string[],
): { revoke: string[]; give: string[] } {
  const roles = new Set(
    old.filter((g) => (g.scopeId as string) === fromBranchScopeId).map((g) => g.role ?? ""),
  );
  roles.delete("");
  return {
    revoke: old.map((g) => g.id as string),
    give: [...roles].filter((r) => !heldOnTarget.includes(r)).sort(),
  };
}

export async function onStaffTransferCompleted(msg: StaffTransferCompletedV1): Promise<void> {
  if (msg.version !== 1) {
    warn("staff-transfer-completed: unknown version, skipped", { version: msg.version });
    return;
  }
  const from = msg.fromBranch;
  if (!msg.userId || !from) return; // no login, or no branch left: nothing to re-point
  const userId = msg.userId;
  const tenantUuid = fromPublicId("tenant", msg.tenantId);
  const userUuid = fromPublicId("user", userId);

  const done = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const rows = await em.execute<{ id: string }[]>(
      `SELECT id::text FROM grants
        WHERE subject_user_id = ?::uuid
          AND role = ANY(?::text[])
          AND revoked_at IS NULL
          AND origin_account_id IS NULL
          AND scope_path <@ ?::ltree
          AND created_at <= ?::timestamptz`,
      [userUuid, `{${COACH_ROLES.join(",")}}`, from.path, msg.completedAt],
    );
    if (rows.length === 0) return null;
    const old = await em.find(GrantRow, {
      id: { $in: rows.map((r) => toPublicId("grant", r.id)) as never[] },
    });
    const held = msg.toBranch
      ? await em.find(GrantRow, {
          subjectUserId: userId as never,
          scopeId: msg.toBranch.scopeId as never,
          role: { $in: [...COACH_ROLES] },
          revokedAt: null,
        })
      : [];
    const plan = planTransferGrants(
      old,
      from.scopeId,
      held.map((g) => g.role ?? ""),
    );
    const now = new Date();
    for (const g of old) {
      g.revokedAt = now;
      g.revokedBy = null;
      g.updatedAt = now;
    }
    const to = msg.toBranch;
    const given = to
      ? plan.give.map((role) =>
          em.create(GrantRow, {
            id: newPublicId("grant"),
            tenantId: msg.tenantId as never,
            scopeId: to.scopeId as never,
            scopePath: to.path,
            subjectUserId: userId as never,
            role,
            permission: null,
            conditions: [],
            startsAt: null,
            expiresAt: null,
            note: STAFF_TRANSFER_NOTE,
            createdBy: null,
            createdAt: now,
            updatedAt: now,
            revokedAt: null,
            revokedBy: null,
          }),
        )
      : [];
    await em.flush();
    await bumpVersion(em, tenantUuid, userUuid);
    // ACA-2929: the events commit with the grants (iam's outbox), published just below.
    for (const g of given) await stageGrantChange(em, msg.tenantId, "given", g);
    for (const g of old) await stageGrantChange(em, msg.tenantId, "revoked", g);
    return { revoked: old, given };
  });
  if (!done) return;
  await publishGrantChangesSoon(msg.tenantId);

  for (const g of done.given) {
    await auditRecorded.publish(
      systemAuditMessage(msg.tenantId, SYSTEM, {
        action: "grant.given",
        scopePath: g.scopePath,
        target: { type: "grant", id: g.id, label: g.role ?? undefined },
        changes: [
          { field: "subjectUserId", after: g.subjectUserId, class: "internal" },
          { field: "role", after: g.role, class: "public" },
          { field: "transferId", after: msg.transferId, class: "internal" },
        ],
        dedupeKey: `grant.given:staff-transfer:${msg.transferId}:${g.role}`,
      }),
    );
  }
  for (const g of done.revoked) {
    await auditRecorded.publish(
      systemAuditMessage(msg.tenantId, SYSTEM, {
        action: "grant.revoked",
        scopePath: g.scopePath,
        target: { type: "grant", id: g.id, label: g.role ?? undefined },
        changes: [
          { field: "revokedAt", after: g.revokedAt!.toISOString(), class: "public" },
          { field: "transferId", after: msg.transferId, class: "internal" },
        ],
        reason: "Moved to another branch",
        dedupeKey: `grant.revoked:${g.id}`,
      }),
    );
  }
}
