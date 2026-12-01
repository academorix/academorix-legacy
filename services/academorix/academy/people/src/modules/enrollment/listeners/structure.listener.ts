import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { info } from "encore.dev/log";

import {
  ageRuleChanged,
  seasonChanged,
  teamChanged,
  windowChanged,
  type AgeRuleChangedV1,
  type SeasonChangedV1,
  type TeamChangedV1,
  type TeamSnapshotV1,
  type WindowChangedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { TeamRefRow, type TeamRef } from "../../../database/entities/entities";
import { applyTeamRef, type TeamSyncWire } from "../../athletes/actions/internal.action";
import { getOrm } from "../../../database/orm";
import { applySeasonRollover, auditRollover } from "../services/rollover.service";
import { retryOnConflict } from "@academorix/backend-kit/retry";

/*
 * people follows the structure owner (tenancy): team snapshots → `team_refs`; season, age-rule
 * and window messages patch just those fields. Replaces the interim `people.syncTeam` feed
 * (kept for the dev seed / tests). Revisions drop out-of-order redeliveries.
 */

export function teamSyncOf(t: TeamSnapshotV1): TeamSyncWire | null {
  if (!t.season) return null; // a team is placed in a season before people can enrol into it
  return {
    id: t.teamId,
    scopeId: t.scopeId,
    scopePath: t.scopePath,
    branchScopeId: t.branch?.scopeId ?? t.scopeId,
    branchPath: t.branch?.path ?? t.scopePath,
    branchName: t.branch?.name ?? "",
    seasonId: t.season.id,
    seasonName: t.season.name,
    seasonStatus: t.season.status,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
    capacity: t.capacity,
    status: t.status,
    ageRule: t.ageRule,
    coachUserIds: t.coaches.flatMap((c) => (c.userId ? [c.userId] : [])),
    plan: t.plan,
    registrationWindow: t.registrationWindow,
  };
}

export async function onTeamChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const sync = teamSyncOf(msg.team);
  if (!sync) {
    info("team-changed without a season; people waits for one", { team: msg.team.teamId });
    return;
  }
  await retryOnConflict(() => applyTeamRef(msg.tenantId, sync, msg.revision));
}

async function patchTeam(
  tenantId: string,
  teamId: string,
  revision: number,
  patch: (row: TeamRef) => void,
) {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(
      TeamRefRow,
      { id: teamId as never },
      { filters: { scope: false } },
    );
    if (!row || row.structureRevision > revision) return;
    patch(row);
    row.structureRevision = revision;
    row.updatedAt = new Date();
    await em.flush();
  });
}

export async function onAgeRuleChanged(msg: AgeRuleChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await patchTeam(msg.tenantId, msg.teamId, msg.revision, (r) => {
    r.ageRule = msg.ageRule;
  });
}

export async function onWindowChanged(msg: WindowChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await patchTeam(msg.tenantId, msg.teamId, msg.revision, (r) => {
    r.registrationWindow = msg.registrationWindow;
  });
}

export async function onSeasonChanged(msg: SeasonChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const rows = await em.find(
      TeamRefRow,
      { seasonId: msg.season.id as never },
      { filters: { scope: false } },
    );
    for (const r of rows) {
      r.seasonName = msg.season.name;
      r.seasonStatus = msg.season.status;
      r.updatedAt = new Date();
    }
    await em.flush();
  });
  if (msg.kind === "rolled_over" && msg.rollover) {
    const r = await applySeasonRollover(msg.tenantId, msg.season, msg.rollover);
    await auditRollover(msg.tenantId, msg.season, msg.rollover, r, msg.dedupeKey);
  }
}

export const _teams = new Subscription(teamChanged, "people-teams", { handler: onTeamChanged });
export const _seasons = new Subscription(seasonChanged, "people-seasons", {
  handler: onSeasonChanged,
});
export const _ageRules = new Subscription(ageRuleChanged, "people-age-rules", {
  handler: onAgeRuleChanged,
});
export const _windows = new Subscription(windowChanged, "people-windows", {
  handler: onWindowChanged,
});
