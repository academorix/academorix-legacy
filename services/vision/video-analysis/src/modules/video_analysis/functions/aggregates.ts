// Academorix file contract:
// Purpose: the aggregate tables of the Vision data platform (ADR 0080 decision 4): per player and match (each period), per player and 5-minute window, per team and match, and per season, rebuilt with set-based SQL for one approved match and its team's season.
// Boundary: runs in the caller's tenant transaction (RLS: every row read and written is the academy's own); player rows only for tracks linked to a consented athlete on an approved match; never a development reading, never sent anywhere.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { fromPublicId } from "@academorix/db";
import { videoSeasonKey } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { VideoMatchRow } from "../../../database/entities/entities";
import { matchSample } from "../../match_analysis/services/pipeline.service";

type Em = EntityManager;

/** Metrics whose match figure is the best of the tracks (a peak), not their sum. */
export const PEAK_METRICS = ["top_speed_mps"] as const;
/** Team rows from the worker's network numbers carry this prefix (`network_density` …). */
export const NETWORK_PREFIX = "network_";

const PEAK_SQL = `metric IN (${PEAK_METRICS.map((m) => `'${m}'`).join(", ")})`;

/**
 * Rebuild one match's aggregate rows, then its team's season. A match that is not approved keeps
 * none (review is not over; a deleted or reopened match loses them). Returns the team and season it
 * touched, or null when the match is gone.
 */
export async function refreshMatchAggregates(
  em: Em,
  matchId: string,
): Promise<{ teamId: string; seasonKey: string } | null> {
  const m = await em.findOne(VideoMatchRow, { id: matchId });
  if (!m) return null;
  const mu = fromPublicId("videoMatch", matchId);
  const teamId = String(m.teamId);
  const tu = fromPublicId("team", teamId);
  const seasonKey = videoSeasonKey(m.startsAt);
  await em.execute("DELETE FROM video_agg_player_match WHERE match_id = ?", [mu]);
  await em.execute("DELETE FROM video_agg_player_window WHERE match_id = ?", [mu]);
  await em.execute("DELETE FROM video_agg_team_match WHERE match_id = ?", [mu]);
  if (m.status === "approved") {
    const sample = await matchSample(em, matchId);
    // Per player and period: the numbers per period (match data), and for the whole match the
    // per-player numbers the coach approved where no whole-match number per period exists. Only
    // tracks linked to an athlete (a link exists only while the athlete is consented).
    await em.execute(
      `INSERT INTO video_agg_player_match
         (id, tenant_id, match_id, team_id, season_key, athlete_id, sample, period, metric, value, confidence, refreshed_at)
       SELECT gen_random_uuid(), ti.tenant_id, ti.match_id, ?::uuid, ?, ti.athlete_id, ?, x.period, x.metric,
              CASE WHEN x.${PEAK_SQL} THEN max(x.value) ELSE sum(x.value) END, min(x.confidence), now()
         FROM (
           SELECT pm.track_id, pm.period, pm.metric, pm.value, pm.confidence
             FROM video_period_metrics pm WHERE pm.match_id = ?
           UNION ALL
           SELECT p.track_id, 0, p.metric, p.value, p.confidence
             FROM video_player_metrics p
            WHERE p.match_id = ?
              AND NOT EXISTS (SELECT 1 FROM video_period_metrics q
                               WHERE q.match_id = p.match_id AND q.track_id = p.track_id
                                 AND q.period = 0 AND q.metric = p.metric)
         ) x
         JOIN video_track_identities ti ON ti.match_id = ? AND ti.track_id = x.track_id
        WHERE ti.athlete_id IS NOT NULL
        GROUP BY ti.tenant_id, ti.match_id, ti.athlete_id, x.period, x.metric`,
      [tu, seasonKey, sample, mu, mu, mu],
    );
    await em.execute(
      `INSERT INTO video_agg_player_window
         (id, tenant_id, match_id, team_id, season_key, athlete_id, sample, start_ms, metric, value, confidence, refreshed_at)
       SELECT gen_random_uuid(), ti.tenant_id, ti.match_id, ?::uuid, ?, ti.athlete_id, ?, w.start_ms, w.metric,
              CASE WHEN w.${PEAK_SQL} THEN max(w.value) ELSE sum(w.value) END, min(w.confidence), now()
         FROM video_window_metrics w
         JOIN video_track_identities ti ON ti.match_id = w.match_id AND ti.track_id = w.track_id
        WHERE w.match_id = ? AND ti.athlete_id IS NOT NULL
        GROUP BY ti.tenant_id, ti.match_id, ti.athlete_id, w.start_ms, w.metric`,
      [tu, seasonKey, sample, mu],
    );
    // The team: the players measured (an excluded child adds nothing), and the worker's network.
    await em.execute(
      `INSERT INTO video_agg_team_match
         (id, tenant_id, match_id, team_id, season_key, sample, period, metric, value, players, refreshed_at)
       SELECT gen_random_uuid(), a.tenant_id, a.match_id, ?::uuid, ?, ?, a.period, a.metric,
              CASE WHEN a.${PEAK_SQL} THEN max(a.value) ELSE sum(a.value) END,
              count(DISTINCT a.athlete_id), now()
         FROM video_agg_player_match a WHERE a.match_id = ?
        GROUP BY a.tenant_id, a.match_id, a.period, a.metric
       UNION ALL
       SELECT gen_random_uuid(), n.tenant_id, n.match_id, ?::uuid, ?, ?, n.period, '${NETWORK_PREFIX}' || n.metric,
              n.value, 0, now()
         FROM video_network_metrics n WHERE n.match_id = ? AND n.track_id IS NULL`,
      [tu, seasonKey, sample, mu, tu, seasonKey, sample, mu],
    );
  }
  await rebuildSeason(em, teamId, seasonKey);
  return { teamId, seasonKey };
}

/**
 * Rebuild one team's season rows (players and the team, demo-engine matches apart) from the match
 * rows: matches, total, best and average of each whole-match figure.
 */
export async function rebuildSeason(em: Em, teamId: string, seasonKey: string): Promise<void> {
  const tu = fromPublicId("team", teamId);
  await em.execute("DELETE FROM video_agg_season WHERE team_id = ? AND season_key = ?", [
    tu,
    seasonKey,
  ]);
  await em.execute(
    `INSERT INTO video_agg_season
       (id, tenant_id, season_key, team_id, athlete_id, sample, metric, matches, total, best, average, refreshed_at)
     SELECT gen_random_uuid(), tenant_id, season_key, team_id, athlete_id, sample, metric,
            count(DISTINCT match_id), sum(value), max(value), avg(value), now()
       FROM video_agg_player_match
      WHERE team_id = ? AND season_key = ? AND period = 0
      GROUP BY tenant_id, season_key, team_id, athlete_id, sample, metric
     UNION ALL
     SELECT gen_random_uuid(), tenant_id, season_key, team_id, NULL, sample, metric,
            count(DISTINCT match_id), sum(value), max(value), avg(value), now()
       FROM video_agg_team_match
      WHERE team_id = ? AND season_key = ? AND period = 0
      GROUP BY tenant_id, season_key, team_id, sample, metric`,
    [tu, seasonKey, tu, seasonKey],
  );
}

/**
 * Delete one match's aggregate rows and its team's season rows, rebuilding nothing (a withdrawal
 * while the flag is off: nothing new may be written, and no sum that counted the athlete may stay).
 */
export async function purgeMatchAggregates(em: Em, matchId: string): Promise<void> {
  const m = await em.findOne(VideoMatchRow, { id: matchId });
  if (!m) return;
  const mu = fromPublicId("videoMatch", matchId);
  await em.execute("DELETE FROM video_agg_player_match WHERE match_id = ?", [mu]);
  await em.execute("DELETE FROM video_agg_player_window WHERE match_id = ?", [mu]);
  await em.execute("DELETE FROM video_agg_team_match WHERE match_id = ?", [mu]);
  await em.execute("DELETE FROM video_agg_season WHERE team_id = ? AND season_key = ?", [
    fromPublicId("team", String(m.teamId)),
    videoSeasonKey(m.startsAt),
  ]);
}

/** Rebuild several matches' rows (a withdrawal touches every match the athlete was in). */
export async function refreshMatchesAggregates(em: Em, matchIds: readonly string[]): Promise<void> {
  for (const id of new Set(matchIds)) await refreshMatchAggregates(em, id);
}
