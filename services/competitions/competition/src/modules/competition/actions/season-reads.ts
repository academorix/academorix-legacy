import {
  matchResultFor,
  publicScoreboard,
  scoreboardAllowed,
  type SeasonReelMatch,
} from "@academorix/domain";
import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import {
  CompetitionRow,
  CompSquadRow,
  CompTeamRow,
  EntryRow,
  FixtureRow,
  MatchEventRow,
  type CompTeam,
  type Entry,
  type FixtureRec,
} from "../../../database/entities/entities";
import { toLogEvent } from "../../match_day/functions/match-view.function";
import type { Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { scoreSwitches } from "./site-results.action";

/*
 * Two internal reads for L-C1 (ACA-1452). expose: false, no auth: the calling service names the
 * academy, like the other internal endpoints of this service, and answers to its own rules first.
 *
 *   POST /internal/competition/athlete-season-matches   video-analysis' season reel: one child's
 *        completed matches in a window, as the results say (their own goals, the score from our
 *        side, the other club's name). Called only after video-analysis checked that the caller
 *        is the child's guardian (or the adult athlete) and that a guardian agreed to the reel.
 *   POST /internal/competition/reception-scores         front-desk's reception screen: today's
 *        matches with team names and counts only (`publicScoreboard` for a match with a log, the
 *        result otherwise); never a person; counts follow the website's rule (`scoreboardAllowed`
 *        with the team's `comp_team_site` switches): none under 9, none with the scores switched
 *        off, none for an unreadable age group unless the academy showed scores by hand.
 */

const DAY_MS = 86_400_000;
/** The widest window either read accepts (a season; a desk day). */
const MAX_WINDOW_DAYS = 400;

function windowOf(from: string, to: string): { from: Date; to: Date } {
  const f = new Date(from);
  const t = new Date(to);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || !(f < t))
    throw coded.invalidArgument("competition_season_window_invalid", "from and to are a window");
  if (t.getTime() - f.getTime() > MAX_WINDOW_DAYS * DAY_MS)
    throw coded.invalidArgument("competition_season_window_invalid", "the window is too wide");
  return { from: f, to: t };
}

/** The other side's club name and whether we are the home side. */
function sidesOf(entries: readonly Entry[], f: FixtureRec) {
  const home = entries.find((e) => e.id === f.homeEntryId);
  const away = entries.find((e) => e.id === f.awayEntryId);
  const oursIsHome = !!home?.teamId && home.teamId === f.teamId;
  return { oursIsHome, opponent: (oursIsHome ? away?.name : home?.name) ?? null };
}

async function entriesOf(em: Em, fixtures: readonly FixtureRec[]): Promise<Entry[]> {
  const ids = [...new Set(fixtures.map((f) => String(f.competitionId)))];
  return ids.length ? em.find(EntryRow, { competitionId: { $in: ids } }) : [];
}

export const athleteSeasonMatches = api(
  { expose: false, method: "POST", path: "/internal/competition/athlete-season-matches" },
  async (req: {
    tenantId: string;
    athleteId: string;
    from: string;
    to: string;
  }): Promise<{ matches: SeasonReelMatch[] }> =>
    guard(async () => {
      const w = windowOf(req.from, req.to);
      if (!tryFromPublicId("athlete", req.athleteId)) return { matches: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const teamIds = [
          ...new Set(
            (await em.find(CompSquadRow, { athleteId: req.athleteId })).map((s) =>
              String(s.teamId),
            ),
          ),
        ];
        if (!teamIds.length) return { matches: [] };
        const fixtures = await em.find(
          FixtureRow,
          {
            teamId: { $in: teamIds },
            status: "completed",
            startsAt: { $gte: w.from, $lt: w.to },
          },
          { orderBy: { startsAt: "asc" } },
        );
        const entries = await entriesOf(em, fixtures);
        const matches: SeasonReelMatch[] = [];
        for (const f of fixtures) {
          if (!f.result || f.awayEntryId === null) continue;
          const s = sidesOf(entries, f);
          const r = matchResultFor(f.result, s.oursIsHome);
          if (!r) continue;
          const goals = f.scorers
            .filter((x) => String(x.athleteId) === req.athleteId)
            .reduce((n, x) => n + x.count, 0);
          matches.push({
            fixtureId: String(f.id),
            startsAt: f.startsAt.toISOString(),
            opponent: s.opponent,
            ours: r.ours,
            theirs: r.theirs,
            goals,
          });
        }
        return { matches };
      });
    }),
);

export interface ReceptionScoreWire {
  fixtureId: string;
  teamName: string;
  /** The other club's name (a club, never a person). */
  opponent: string | null;
  sportKey: string;
  startsAt: string;
  /** scheduled | live | break | full_time | completed | cancelled | postponed */
  status: string;
  /** Null when the public score rule hides the team's scores, and before a count exists. */
  ours: number | null;
  theirs: number | null;
  scoresHidden: boolean;
  /** The team's scope path: the desk keeps only teams under the caller's grants and branch. */
  scopePath: string;
}

export const receptionScores = api(
  { expose: false, method: "POST", path: "/internal/competition/reception-scores" },
  async (req: {
    tenantId: string;
    from: string;
    to: string;
  }): Promise<{ scores: ReceptionScoreWire[] }> =>
    guard(async () => {
      const w = windowOf(req.from, req.to);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const fixtures = (
          await em.find(
            FixtureRow,
            { teamId: { $ne: null }, startsAt: { $gte: w.from, $lt: w.to } },
            { orderBy: { startsAt: "asc" }, limit: 50 },
          )
        ).filter((f) => f.awayEntryId !== null);
        if (!fixtures.length) return { scores: [] };
        const entries = await entriesOf(em, fixtures);
        const comps = await em.find(CompetitionRow, {
          id: { $in: [...new Set(fixtures.map((f) => String(f.competitionId)))] },
        });
        const teams = new Map<string, CompTeam>(
          (
            await em.find(
              CompTeamRow,
              { id: { $in: [...new Set(fixtures.map((f) => String(f.teamId)))] } },
              { filters: { scope: false } },
            )
          ).map((t) => [String(t.id), t]),
        );
        const switches = await scoreSwitches(em, req.tenantId, [...teams.keys()]);
        const scores: ReceptionScoreWire[] = [];
        for (const f of fixtures) {
          const team = teams.get(String(f.teamId));
          const c = comps.find((x) => x.id === f.competitionId);
          if (!team || !c || c.format === "gala") continue;
          const s = sidesOf(entries, f);
          const rule = { ageGroup: team.ageGroup, ...switches(String(team.id)) };
          const hidden = !scoreboardAllowed(rule);
          const log = await em.find(
            MatchEventRow,
            { fixtureId: f.id },
            { orderBy: { recordedAt: "asc" } },
          );
          let ours: number | null = null;
          let theirs: number | null = null;
          let status = f.status;
          if (log.length) {
            const v = publicScoreboard({
              teamName: team.name,
              opponentName: s.opponent,
              showOpponent: true,
              sportKey: c.sportKey,
              ...rule,
              startsAt: f.startsAt,
              events: log.map(toLogEvent),
            });
            ours = v.ours;
            theirs = v.theirs;
            if (f.status !== "completed" && v.phase !== "not_started") status = v.phase;
          } else if (f.result && !hidden) {
            const r = matchResultFor(f.result, s.oursIsHome);
            ours = r?.ours ?? null;
            theirs = r?.theirs ?? null;
          }
          scores.push({
            fixtureId: String(f.id),
            teamName: team.name,
            opponent: s.opponent,
            sportKey: c.sportKey,
            startsAt: f.startsAt.toISOString(),
            status,
            ours: hidden ? null : ours,
            theirs: hidden ? null : theirs,
            scoresHidden: hidden,
            scopePath: team.scopePath,
          });
        }
        return { scores };
      });
    }),
);
