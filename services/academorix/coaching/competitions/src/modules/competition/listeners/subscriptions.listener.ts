import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import {
  athleteRegistered,
  enrollmentChanged,
  guardianLinked,
} from "../../../../../../academy/people/src/infra/topics";
import {
  scopeChanged,
  teamChanged,
  type TeamChangedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { applyAthlete, applyGuardian, applySquad, applyTeam } from "../actions/internal.action";
import type { Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { rebaseParams, rebaseSql } from "#lib/ltree";

/* competition follows people's events into its squads read model (upserts: redelivery-safe). */

const inTenant = async (tenantId: string, fn: (em: Em) => Promise<void>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export async function onAthleteRegistered(msg: {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  athlete: { firstName: string; lastName: string };
  guardians: { userId: string }[];
  enrollment?: {
    enrollmentId: string;
    teamId: string;
  } | null;
}): Promise<void> {
  await inTenant(msg.tenantId, async (em) => {
    await applyAthlete(em, msg.tenantId, {
      id: msg.athleteId,
      firstName: msg.athlete.firstName,
      lastName: msg.athlete.lastName,
    });
    for (const g of msg.guardians)
      await applyGuardian(em, msg.tenantId, g.userId, msg.athleteId, true);
    if (msg.enrollment)
      await applySquad(em, msg.tenantId, {
        enrollmentId: msg.enrollment.enrollmentId,
        athleteId: msg.athleteId,
        teamId: msg.enrollment.teamId,
        active: true,
      });
  });
}

export const _athletes = new Subscription(athleteRegistered, "competition-athletes", {
  handler: onAthleteRegistered,
});

export async function onEnrollmentChanged(msg: {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  enrollmentId: string;
  athleteId: string;
  teamId: string;
  kind: "started" | "ended";
}): Promise<void> {
  await inTenant(msg.tenantId, (em) =>
    applySquad(em, msg.tenantId, {
      enrollmentId: msg.enrollmentId,
      athleteId: msg.athleteId,
      teamId: msg.teamId,
      active: msg.kind === "started",
    }),
  );
}

export const _enrollments = new Subscription(enrollmentChanged, "competition-squads", {
  handler: onEnrollmentChanged,
});

export async function onGuardianLinked(msg: {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  userId: string;
  kind: "linked" | "unlinked";
}): Promise<void> {
  await inTenant(msg.tenantId, (em) =>
    applyGuardian(em, msg.tenantId, msg.userId, msg.athleteId, msg.kind === "linked"),
  );
}

export const _guardians = new Subscription(guardianLinked, "competition-guardians", {
  handler: onGuardianLinked,
});

export async function onScopeChanged(msg: {
  version: 1;
  tenantId: string;
  kind: "created" | "activated" | "renamed" | "moved" | "archived";
  path: string;
  oldPath: string | null;
}): Promise<void> {
  if (msg.kind !== "moved" || !msg.oldPath) return;
  await inTenant(msg.tenantId, async (em) => {
    const tenantUuid = fromPublicId("tenant", msg.tenantId);
    await em.execute(
      `UPDATE comp_teams SET scope_path = ${rebaseSql("scope_path")}
        WHERE tenant_id = ?::uuid AND scope_path <@ ?::ltree`,
      [...rebaseParams(msg.oldPath!, msg.path), tenantUuid, msg.oldPath],
    );
  });
}

export const _scopeMoves = new Subscription(scopeChanged, "competition-follow-scopes", {
  handler: onScopeChanged,
});

/** tenancy.team-changed → the teams read model (replaces the interim `competition.syncTeam`). */
export async function onTeamChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const t = msg.team;
  await retryOnConflict(() =>
    inTenant(msg.tenantId, (em) =>
      applyTeam(em, msg.tenantId, {
        id: t.teamId,
        scopePath: t.scopePath,
        name: t.name,
        sportKey: t.sportKey,
        ageGroup: t.ageGroup,
        level: t.level,
        seasonId: t.season?.id ?? null,
        status: t.status,
      }),
    ),
  );
}

export const _teams = new Subscription(teamChanged, "competition-teams", {
  handler: onTeamChanged,
});
