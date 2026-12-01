import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import type { TeamChangedV1, TeamSnapshotV1 } from "../../../../../tenancy/src/infra/topics";
import { COACH_ROLES } from "#lib/coach-scope";
import { systemAuditMessage } from "#lib/system-audit";
import { GrantRow, type Grant } from "../../../database/entities/entities";
import { publishGrantChangesSoon, stageGrantChange } from "../actions/grant-outbox";
import { bumpVersion } from "./grants.service";
import { getOrm } from "../../../database/orm";
import { pgArrayLiteral } from "../actions/pg-array-literal";

/*
 * iam follows `tenancy.team-changed` v1: the team page's coach list is the single source of
 * truth for the `coach` / `head_coach` grants on a team node.
 *
 *   coach with a login on the team   → an active grant on the team node (head_coach → `head_coach`,
 *                                       assistant → `coach`);
 *   coach removed from the team      → every coach-role grant of theirs on the node is revoked
 *                                       (also one an invite gave — the team page removed them);
 *   team archived                    → every coach-role grant on the node is revoked.
 *
 * A coach-role grant on the node for someone the team page never listed (an invite's team grant
 * before the staff member is added to the team) is left alone. Idempotent and ordered by the
 * snapshot `revision`: `team_coach_sync` holds the last applied revision and the logins it
 * granted, in the same transaction as the grants, so a redelivery or an older snapshot is a no-op.
 */

const SYSTEM = "Team coaches";
export const TEAM_COACH_NOTE = "Team coach";

/** The grant role a team-page coach role maps to. */
export function grantRoleFor(role: TeamSnapshotV1["coaches"][number]["role"]): string {
  return role === "head_coach" ? "head_coach" : "coach";
}

/** userId → grant role for the coaches who should hold a grant (none on an archived team). */
export function wantedCoaches(team: TeamSnapshotV1): Map<string, string> {
  const out = new Map<string, string>();
  if (team.status === "archived") return out;
  for (const c of team.coaches) {
    if (!c.userId) continue; // no login yet: nothing to grant
    // A user listed twice keeps the stronger role.
    if (out.get(c.userId) !== "head_coach") out.set(c.userId, grantRoleFor(c.role));
  }
  return out;
}

export interface CoachPlan {
  revoke: Pick<Grant, "id" | "subjectUserId" | "role">[];
  give: { userId: string; role: string }[];
}

/**
 * What to change on the node: `active` are its live coach-role grants, `previous` the logins the
 * last applied snapshot granted. Pure, so the rules are unit-tested without a database.
 */
export function planCoachGrants(
  wanted: Map<string, string>,
  previous: readonly string[],
  active: readonly Pick<Grant, "id" | "subjectUserId" | "role">[],
  archived: boolean,
): CoachPlan {
  const revoke = active.filter((g) => {
    const user = g.subjectUserId as string;
    if (archived) return true;
    const role = wanted.get(user);
    if (role === undefined) return previous.includes(user); // removed on the team page
    return g.role !== role; // role changed (head coach ↔ assistant)
  });
  const kept = active.filter((g) => !revoke.includes(g));
  const give = [...wanted]
    .filter(([u, r]) => !kept.some((g) => (g.subjectUserId as string) === u && g.role === r))
    .map(([userId, role]) => ({ userId, role }));
  return { revoke, give };
}

/**
 * Store the applied snapshot `revision` and the logins it granted for one team: the "previous
 * coaches" list the next team change revokes from (`planCoachGrants`).
 *
 * ACA-683: the list is bound as ONE escaped array literal (`pgArrayLiteral`), every element
 * quoted with `"` and `\` escaped, so a login id holding `,`, `}`, `"`, `\` or a space is stored
 * as exactly that one element: never split into extra ids (which would revoke another user's
 * coach grant), never dropped (which would keep a removed coach's grant), never a 22P02.
 *
 * @param em - The tenant-scoped entity manager (inside `withTenant`, same transaction as the grants).
 * @param tenantUuid - The tenant's uuid (`fromPublicId("tenant", …)`).
 * @param teamId - The team's public id (`tea_…`).
 * @param revision - The snapshot revision just applied.
 * @param userIds - The coach logins (public `usr_…` ids) that revision granted.
 * @param now - The write time.
 */
export async function recordCoachSync(
  em: EntityManager,
  tenantUuid: string,
  teamId: string,
  revision: number,
  userIds: readonly string[],
  now: Date,
): Promise<void> {
  await em.execute(
    `INSERT INTO team_coach_sync (tenant_id, team_id, revision, user_ids, updated_at)
     VALUES (?::uuid, ?, ?, ?::text[], ?)
     ON CONFLICT (tenant_id, team_id)
     DO UPDATE SET revision = EXCLUDED.revision, user_ids = EXCLUDED.user_ids,
                   updated_at = EXCLUDED.updated_at`,
    [tenantUuid, teamId, revision, pgArrayLiteral(userIds), now],
  );
}

/** Apply one `tenancy.team-changed` v1 snapshot to the team node's coach-role grants. */
export async function onTeamCoachesChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) {
    warn("team-changed: unknown version, skipped", { version: msg.version });
    return;
  }
  const team = msg.team;
  const tenantUuid = fromPublicId("tenant", msg.tenantId);
  const wanted = wantedCoaches(team);

  const done = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const [held] = await em.execute<{ revision: number; user_ids: string[] }[]>(
      `SELECT revision, user_ids FROM team_coach_sync
        WHERE tenant_id = ?::uuid AND team_id = ? FOR UPDATE`,
      [tenantUuid, team.teamId],
    );
    if (held && held.revision >= msg.revision) return null; // redelivery or out of order
    const active = await em.find(GrantRow, {
      scopeId: team.scopeId as never,
      role: { $in: [...COACH_ROLES] },
      revokedAt: null,
    });
    const plan = planCoachGrants(wanted, held?.user_ids ?? [], active, team.status === "archived");
    const now = new Date();
    const revoked = active.filter((g) => plan.revoke.some((r) => r.id === g.id));
    for (const g of revoked) {
      g.revokedAt = now;
      g.revokedBy = null;
      g.updatedAt = now;
    }
    const given = plan.give.map(({ userId, role }) =>
      em.create(GrantRow, {
        id: newPublicId("grant"),
        tenantId: msg.tenantId as never,
        scopeId: team.scopeId as never,
        scopePath: team.scopePath,
        subjectUserId: userId as never,
        role,
        permission: null,
        conditions: [],
        startsAt: null,
        expiresAt: null,
        note: TEAM_COACH_NOTE,
        createdBy: null,
        createdAt: now,
        updatedAt: now,
        revokedAt: null,
        revokedBy: null,
      }),
    );
    await em.flush();
    await recordCoachSync(em, tenantUuid, team.teamId, msg.revision, [...wanted.keys()], now);
    const users = new Set([...revoked, ...given].map((g) => g.subjectUserId as string));
    for (const u of users) await bumpVersion(em, tenantUuid, fromPublicId("user", u));
    // ACA-2929: the events commit with the grants (iam's outbox), published just below.
    for (const g of given) await stageGrantChange(em, msg.tenantId, "given", g);
    for (const g of revoked) await stageGrantChange(em, msg.tenantId, "revoked", g);
    return { revoked, given };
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
        ],
        dedupeKey: `grant.given:team:${team.teamId}:${msg.revision}:${g.subjectUserId}`,
      }),
    );
  }
  for (const g of done.revoked) {
    await auditRecorded.publish(
      systemAuditMessage(msg.tenantId, SYSTEM, {
        action: "grant.revoked",
        scopePath: g.scopePath,
        target: { type: "grant", id: g.id, label: g.role ?? undefined },
        changes: [{ field: "revokedAt", after: g.revokedAt!.toISOString(), class: "public" }],
        reason: team.status === "archived" ? "Team archived" : "Removed from the team",
        dedupeKey: `grant.revoked:${g.id}`,
      }),
    );
  }
}
