import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";
import { identity, tenancy } from "~encore/clients";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import {
  emailVerified,
  type EmailVerifiedV1,
} from "../../../../../../id/identity/src/infra/topics";
import {
  guardianLinked,
  type GuardianLinkedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import { staffTransferCompleted, teamChanged } from "../../../../../tenancy/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { systemAuditMessage } from "#lib/system-audit";
import { GrantRow } from "../../../database/entities/entities";
import { publishGrantChangesSoon, stageGrantChange } from "../actions/grant-outbox";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";
import { onStaffTransferCompleted } from "../services/staff-transfer-grants.service";
import { onTeamCoachesChanged } from "../services/team-coaches.service";

/*
 * iam follows `people.guardian-linked` v1:
 *
 *   linked, childCount > 0    → an active `guardian` role grant on the tenant root with the
 *                               `own-children` condition (one per user; a second link is a no-op);
 *   unlinked, childCount = 0  → every active `guardian` grant of that user is revoked (soft).
 *
 * Idempotent (redelivery finds the grant already in the wanted state) and ordered by
 * `occurredAt`: a stale message — a link older than the latest revoke, or an unlink older than
 * the active grant — is dropped, so at-least-once delivery out of order can't flip the result.
 * The children themselves travel on the subject (`childIds`) from people, never on the grant.
 */

export const GUARDIAN_ROLE = "guardian";
export const GUARDIAN_CONDITIONS = ["own-children"];
const SYSTEM = "Guardian links";

export async function onGuardianLinked(msg: GuardianLinkedV1): Promise<void> {
  if (msg.version !== 1) {
    warn("guardian-linked: unknown version, skipped", { version: msg.version });
    return;
  }
  const at = new Date(msg.occurredAt);
  const want = msg.kind === "linked" || msg.childCount > 0 ? "granted" : "revoked";
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", msg.tenantId);
  const userUuid = fromPublicId("user", msg.userId);

  if (want === "granted") {
    const root = await tenancy.rootScope({
      authData: authAs({ tenantID: msg.tenantId, name: SYSTEM }),
    });
    const created = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      const rows = await em.find(
        GrantRow,
        { subjectUserId: msg.userId as never, role: GUARDIAN_ROLE },
        { orderBy: { updatedAt: "desc" } },
      );
      if (rows.some((g) => !g.revokedAt)) return null; // already a guardian
      const lastRevoke = rows.find((g) => g.revokedAt)?.revokedAt;
      if (lastRevoke && lastRevoke > at) return null; // a later unlink already won
      const now = new Date();
      const row = em.create(GrantRow, {
        id: newPublicId("grant"),
        tenantId: msg.tenantId as never,
        scopeId: root.id as never,
        scopePath: root.path,
        subjectUserId: msg.userId as never,
        role: GUARDIAN_ROLE,
        permission: null,
        conditions: GUARDIAN_CONDITIONS,
        startsAt: null,
        expiresAt: null,
        note: "Linked guardian",
        createdBy: null,
        createdAt: now,
        updatedAt: now,
        revokedAt: null,
        revokedBy: null,
      });
      await em.flush();
      await bumpVersion(em, tenantUuid, userUuid);
      // ACA-2929: the event commits with the grant (iam's outbox), published just below.
      await stageGrantChange(em, msg.tenantId, "given", row);
      return row;
    });
    if (created) await publishGrantChangesSoon(msg.tenantId);
    if (created)
      await auditRecorded.publish(
        systemAuditMessage(msg.tenantId, SYSTEM, {
          action: "grant.given",
          scopePath: created.scopePath,
          target: { type: "grant", id: created.id, label: GUARDIAN_ROLE, athleteId: msg.athleteId },
          changes: [
            { field: "subjectUserId", after: msg.userId, class: "internal" },
            { field: "role", after: GUARDIAN_ROLE, class: "public" },
            { field: "conditions", after: GUARDIAN_CONDITIONS, class: "public" },
          ],
          dedupeKey: `grant.given:guardian:${msg.dedupeKey}`,
        }),
      );
    return;
  }

  const revoked = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const active = await em.find(GrantRow, {
      subjectUserId: msg.userId as never,
      role: GUARDIAN_ROLE,
      revokedAt: null,
    });
    const due = active.filter((g) => g.createdAt <= at); // a newer link keeps its grant
    if (!due.length) return [];
    const now = new Date();
    for (const g of due) {
      g.revokedAt = now;
      g.revokedBy = null;
      g.updatedAt = now;
    }
    await em.flush();
    await bumpVersion(em, tenantUuid, userUuid);
    // ACA-2929: the events commit with the revocations (iam's outbox), published just below.
    for (const g of due) await stageGrantChange(em, msg.tenantId, "revoked", g);
    return due;
  });
  if (revoked.length) await publishGrantChangesSoon(msg.tenantId);
  for (const g of revoked)
    await auditRecorded.publish(
      systemAuditMessage(msg.tenantId, SYSTEM, {
        action: "grant.revoked",
        scopePath: g.scopePath,
        target: { type: "grant", id: g.id, label: GUARDIAN_ROLE, athleteId: msg.athleteId },
        changes: [{ field: "revokedAt", after: g.revokedAt!.toISOString(), class: "public" }],
        reason: "Last child unlinked",
        dedupeKey: `grant.revoked:${g.id}`,
      }),
    );
}

export const _guardianLinked = new Subscription(guardianLinked, "iam-guardian-role", {
  handler: onGuardianLinked,
});

/**
 * `identity.email-verified` v1: an invitee who accepted a staff invite before proving their
 * address holds a `pending` membership (inert, spec 4.1); now that it is proven, activate it.
 * The same goes for a member an organization added by email (BL 2.12): they hold an active
 * organization grant (`origin_account_id`) there. Idempotent: addMembership on an existing row
 * only flips it to active. Academies where the user accepted no staff invite and holds no
 * organization grant are left alone (people handles the guardian path).
 */
export async function onInviteeVerified(msg: EmailVerifiedV1): Promise<void> {
  const accepted = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT 1 AS n FROM staff_invites
        WHERE tenant_id = ?::uuid AND accepted_by = ?::uuid AND status = 'accepted'
       UNION ALL
       SELECT 1 AS n FROM grants
        WHERE tenant_id = ?::uuid AND subject_user_id = ?::uuid
          AND origin_account_id IS NOT NULL AND revoked_at IS NULL
       LIMIT 1`,
      [
        fromPublicId("tenant", msg.tenantId),
        fromPublicId("user", msg.userId),
        fromPublicId("tenant", msg.tenantId),
        fromPublicId("user", msg.userId),
      ],
    ),
  );
  if (accepted.length === 0) return;
  const r = await identity.addMembership({
    userId: msg.userId,
    tenantId: msg.tenantId,
    personas: [],
  });
  if (!r.active) warn("invitee verified but membership still pending", { tenantId: msg.tenantId });
}

export const _inviteeVerified = new Subscription(emailVerified, "iam-invitee-verified", {
  handler: onInviteeVerified,
});

/** `tenancy.team-changed` v1 → coach / head_coach grants on the team node (`team-coaches.ts`). */
export const _teamCoaches = new Subscription(teamChanged, "iam-team-coaches", {
  handler: onTeamCoachesChanged,
});

/** `tenancy.staff-transfer-completed` v1 → coach grants follow the staff member (ACA-448). */
export const _staffTransferGrants = new Subscription(
  staffTransferCompleted,
  "iam-staff-transfer-grants",
  { handler: onStaffTransferCompleted },
);
