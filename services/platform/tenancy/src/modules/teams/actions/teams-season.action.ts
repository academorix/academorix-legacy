import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { loadAcademy, type Idem } from "../../tenancy/actions/console.action";
import { getOrm } from "../../../database/orm";
import { gate } from "../../tenancy/actions/gate";

/*
 * `PUT /tenancy/teams/season` (backlog J7) — put many teams into one season (or none) in one
 * call, for an academy that imported its teams without a season column. Each team is saved
 * through the same internal `saveTeam` as an edit in the console, so the team-changed
 * snapshot goes out once per team; coaches, age rule and window are kept as they are.
 * `structure.edit` on every team (checked for all before the first is changed).
 */

const MAX_TEAMS = 200;

export interface SetTeamsSeasonRequest extends Idem {
  teamIds: string[];
  /** The season to put them in; null takes them out of any season. */
  seasonId: string | null;
}

export interface SetTeamsSeasonResult {
  /** Teams whose season changed. */
  updated: string[];
  /** Teams already in that season (left alone). */
  unchanged: string[];
}

export const setTeamsSeason = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/tenancy/teams/season" },
  async (req: SetTeamsSeasonRequest): Promise<SetTeamsSeasonResult> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("teams", a.tenantID);
      if (!req.teamIds.length)
        throw coded.invalidArgument("tenancy_choose_at_least_one_team", "choose at least one team");
      if (req.teamIds.length > MAX_TEAMS)
        throw coded.invalidArgument(
          "tenancy_at_most_teams_at_time",
          `at most ${MAX_TEAMS} teams at a time`,
        );
      for (const id of req.teamIds) fromPublicId("team", id);
      if (req.seasonId) fromPublicId("season", req.seasonId);
      // Authorise before the helper (C-37): a replay never runs the callback.
      const orm = await getOrm();
      const x = await withTenant(orm, a, (em) => loadAcademy(em, a.tenantID));
      const season = req.seasonId ? x.seasons.find((s) => s.id === req.seasonId) : null;
      if (req.seasonId && !season)
        throw coded.notFound("tenancy_season_not_found", "season not found");
      if (season && (season.status === "closed" || season.status === "archived"))
        throw coded.failedPrecondition(
          "tenancy_is_pick_upcoming_or_active_season",
          `"${season.name}" is ${season.status}; pick an upcoming or active season`,
        );
      const teams = [...new Set(req.teamIds)].map((id) => {
        const t = x.teams.find((z) => z.id === id);
        // Same answer for "not there" and "not yours": no existence leak.
        if (!t || !can(a, "structure.edit", t.scopePath))
          throw coded.notFound("tenancy_team_not_found", "team not found");
        return t;
      });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setTeamsSeason",
          key: req.idempotencyKey,
        },
        async () => {
          const updated: string[] = [];
          const unchanged: string[] = [];
          for (const t of teams) {
            if ((t.input.seasonId ?? null) === req.seasonId) {
              unchanged.push(t.id);
              continue;
            }
            await tenancy.saveTeam({ ...t.input, seasonId: req.seasonId } as never);
            updated.push(t.id);
          }
          if (updated.length)
            await recordAudit(a, a.tenantID, {
              action: "team.updated",
              scopePath: teams[0]!.scopePath,
              target: { type: "team", id: updated[0]!, label: `${updated.length} teams` },
              changes: [
                { field: "teams", after: updated.length, class: "public" },
                { field: "seasonId", after: req.seasonId, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return { updated, unchanged };
        },
      );
    }),
);
