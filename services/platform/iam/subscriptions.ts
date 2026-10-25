import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";
import { identity, tenancy } from "~encore/clients";

import { auditRecorded } from "../audit/events";
import { emailVerified, type EmailVerifiedV1 } from "../identity/events";
import {
  athleteUpdated,
  guardianLinked,
  type AthleteUpdatedV1,
  type GuardianLinkedV1,
} from "../../academy/people/events";
import { teamChanged } from "../tenancy/events";
import { authAs } from "../../lib/synthetic-auth";
import { systemAuditMessage } from "../../lib/system-audit";
import { GrantRow } from "./entities";
import { publishGrant } from "./events";
import { bumpVersion } from "./grants";
import { getOrm } from "./orm";
import { onTeamCoachesChanged } from "./team-coaches";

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
    await ensureRootGrant({
      tenantId: msg.tenantId,
      userId: msg.userId,
      athleteId: msg.athleteId,
      role: GUARDIAN_ROLE,
      conditions: GUARDIAN_CONDITIONS,
      note: "Linked guardian",
      system: SYSTEM,
      at,
      dedupeKey: `grant.given:guardian:${msg.dedupeKey}`,
    });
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
    return due;
  });
  for (const g of revoked) await publishGrant(msg.tenantId, "revoked", g);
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
 * One active `role` grant (with `conditions`) on the tenant root for the user; a no-op when one
 * is active, or when a revoke newer than `at` already won. Publishes + audits a new grant.
 */
async function ensureRootGrant(g: {
  tenantId: string;
  userId: string;
  athleteId: string;
  role: string;
  conditions: string[];
  note: string;
  system: string;
  at: Date;
  dedupeKey: string;
}): Promise<void> {
  const orm = await getOrm();
  const root = await tenancy.rootScope({
    authData: authAs({ tenantID: g.tenantId, name: g.system }),
  });
  const created = await withTenant(orm, { tenantID: g.tenantId }, async (em) => {
    // Two deliveries with different dedupe keys may race; serialise the check-then-insert.
    await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `grant:${g.tenantId}:${g.userId}:${g.role}`,
    ]);
    const rows = await em.find(
      GrantRow,
      { subjectUserId: g.userId as never, role: g.role },
      { orderBy: { updatedAt: "desc" } },
    );
    if (rows.some((r) => !r.revokedAt)) return null; // already holds it
    const lastRevoke = rows.find((r) => r.revokedAt)?.revokedAt;
    if (lastRevoke && lastRevoke > g.at) return null; // a later revoke already won
    const now = new Date();
    const row = em.create(GrantRow, {
      id: newPublicId("grant"),
      tenantId: g.tenantId as never,
      scopeId: root.id as never,
      scopePath: root.path,
      subjectUserId: g.userId as never,
      role: g.role,
      permission: null,
      conditions: g.conditions,
      startsAt: null,
      expiresAt: null,
      note: g.note,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
      revokedAt: null,
      revokedBy: null,
    });
    await em.flush();
    await bumpVersion(em, fromPublicId("tenant", g.tenantId), fromPublicId("user", g.userId));
    return row;
  });
  if (!created) return;
  await publishGrant(g.tenantId, "given", created);
  await auditRecorded.publish(
    systemAuditMessage(g.tenantId, g.system, {
      action: "grant.given",
      scopePath: created.scopePath,
      target: { type: "grant", id: created.id, label: g.role, athleteId: g.athleteId },
      changes: [
        { field: "subjectUserId", after: g.userId, class: "internal" },
        { field: "role", after: g.role, class: "public" },
        { field: "conditions", after: g.conditions, class: "public" },
      ],
      dedupeKey: g.dedupeKey,
    }),
  );
}

export const ATHLETE_ROLE = "athlete";
export const ATHLETE_CONDITIONS = ["self"];

/*
 * iam follows `people.athlete-updated` v1: an athlete whose own login is linked (`linked`, from
 * linkAthleteLogin) holds an active `athlete` role grant on the tenant root with the `self`
 * condition (MOB-034: without it an athlete's reads were scoped to nothing and their own profile
 * answered not_found). Only the link announcement grants, never an ordinary edit, so an admin's
 * revoke sticks until the login is linked again; an archived athlete gets nothing.
 * Grant-only: `self` resolves against people's live athlete row, so a grant left behind after
 * a login is unlinked reaches no athlete record.
 */
export async function onAthleteUpdated(msg: AthleteUpdatedV1): Promise<void> {
  if (msg.version !== 1 || !msg.linked || !msg.selfUserId || msg.status !== "active") return;
  await ensureRootGrant({
    tenantId: msg.tenantId,
    userId: msg.selfUserId,
    athleteId: msg.athleteId,
    role: ATHLETE_ROLE,
    conditions: ATHLETE_CONDITIONS,
    note: "Athlete login",
    system: "Athlete logins",
    at: new Date(msg.occurredAt),
    dedupeKey: `grant.given:athlete:${msg.dedupeKey}`,
  });
}

export const _athleteLogins = new Subscription(athleteUpdated, "iam-athlete-role", {
  handler: onAthleteUpdated,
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
