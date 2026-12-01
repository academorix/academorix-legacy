import { withTenant } from "@academorix/db";
import { info } from "encore.dev/log";

import type {
  SeasonRefV1,
  SeasonRolloverV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { recordSystemAudit, SYSTEM } from "../../people/functions/audit-publish.function";
import {
  activeOnTeam,
  createEnrollment,
  enrollmentBlocker,
  lockTeam,
  publishEnrollment,
  tenantRoot,
} from "../../athletes/services/core.service";
import {
  AthleteRow,
  EnrollmentRow,
  TeamRefRow,
  type EnrollmentEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Season rollover step 2 (§11.3): `season-changed` kind `rolled_over` → for every pair in the
 * team map, each athlete still active on the source team gets a placement on the target team when
 * they are eligible under its age rule (the same check `enrollAthlete` runs, no override). The
 * source placement is left as is — ending last season is the season close, not the rollover.
 * Idempotent: an athlete already on the target team is counted, never placed twice.
 */

export interface RolloverOutcome {
  placed: number;
  alreadyPlaced: number;
  /** Outside the target team's age group. */
  ineligible: { athleteId: string; teamId: string; reason: string }[];
  /** Eligible but refused for another reason (team full, archived athlete …). */
  blocked: { athleteId: string; teamId: string; reason: string }[];
}

/** Thrown while a target team's `team-changed` hasn't reached people yet; pub/sub redelivers. */
export class RolloverTargetPending extends Error {}

export async function applySeasonRollover(
  tenantId: string,
  season: SeasonRefV1,
  rollover: SeasonRolloverV1,
): Promise<RolloverOutcome> {
  const out: RolloverOutcome = { placed: 0, alreadyPlaced: 0, ineligible: [], blocked: [] };
  const opened = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const created: EnrollmentEntity[] = [];
    // Check every target first so a redelivery never leaves half the teams placed.
    for (const { toTeamId } of rollover.teamMap) {
      const ref = await em.findOne(
        TeamRefRow,
        { id: toTeamId as never },
        { filters: { scope: false } },
      );
      if (!ref) throw new RolloverTargetPending(`team ${toTeamId} not synced yet`);
    }
    for (const { fromTeamId, toTeamId } of rollover.teamMap) {
      const team = await lockTeam(em, toTeamId);
      for (const source of await activeOnTeam(em, fromTeamId)) {
        const athleteActive = await em.find(
          EnrollmentRow,
          { athleteId: source.athleteId as never, endedOn: null },
          { filters: { scope: false } },
        );
        if (athleteActive.some((e) => e.teamId === toTeamId)) {
          out.alreadyPlaced++;
          continue;
        }
        const athlete = await em.findOne(
          AthleteRow,
          { id: source.athleteId as never },
          { filters: { scope: false } },
        );
        if (!athlete) continue;
        const { why, ageFail } = await enrollmentBlocker(em, SYSTEM, athlete, team, {
          jerseyNumber: null,
        });
        if (ageFail) {
          out.ineligible.push({ athleteId: athlete.id, teamId: toTeamId, reason: ageFail });
          continue;
        }
        if (why) {
          out.blocked.push({ athleteId: athlete.id, teamId: toTeamId, reason: why });
          continue;
        }
        const e = await createEnrollment(
          em,
          tenantId,
          athlete,
          team,
          { squadRole: source.squadRole as never, startedOn: season.startsOn },
          { userId: null, name: "Season rollover" },
          true,
        );
        // Flush per placement so the next capacity check counts it.
        await em.flush();
        created.push(e);
      }
    }
    return created;
  });
  out.placed = opened.length;
  for (const e of opened) await publishEnrollment(tenantId, e, "started");
  return out;
}

/** The audit row for one rollover run: counts only, plus the athletes left behind by id. */
export async function auditRollover(
  tenantId: string,
  season: SeasonRefV1,
  rollover: SeasonRolloverV1,
  r: RolloverOutcome,
  dedupeKey: string,
): Promise<void> {
  if (r.placed === 0 && r.ineligible.length === 0 && r.blocked.length === 0) return;
  info("season rollover placements", {
    season: season.id,
    placed: r.placed,
    ineligible: r.ineligible.length,
    blocked: r.blocked.length,
  });
  await recordSystemAudit(tenantId, "Season rollover", {
    action: "season.athletes_rolled_over",
    scopePath: (await tenantRoot(tenantId))?.path ?? "",
    target: { type: "season", id: season.id, label: season.name },
    changes: [
      { field: "fromSeasonId", after: rollover.fromSeasonId, class: "public" },
      { field: "teams", after: rollover.teamMap.length, class: "public" },
      { field: "athletesPlaced", after: r.placed, class: "public" },
      { field: "athletesAlreadyPlaced", after: r.alreadyPlaced, class: "public" },
      { field: "athletesIneligible", after: r.ineligible.length, class: "public" },
      { field: "athletesBlocked", after: r.blocked.length, class: "public" },
      {
        field: "notMoved",
        after: [...r.ineligible, ...r.blocked].map((x) => `${x.athleteId}→${x.teamId}`).join(", "),
        class: "internal",
      },
    ],
    idempotencyKey: null,
    dedupeKey: `${dedupeKey}:placements`,
  });
}
