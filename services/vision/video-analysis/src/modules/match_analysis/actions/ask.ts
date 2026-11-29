import { fromPublicId, withTenant } from "@academorix/db";
import { VIDEO_PLAYER_STATS_METRICS } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { config } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import {
  coachedFixture,
  consentedAthletes,
  playerStatsOn,
  requireVideoOn,
  NOT_FOUND,
} from "../services/access";
import {
  VideoEventRow,
  VideoMatchRow,
  VideoPlayerMetricRow,
  VideoTrackIdentityRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { matchResultFacts } from "../services/pipeline";
import type { VideoMatchEventsWire } from "../../video_analysis/functions/wire";

/*
 * "Ask about this match" (AI scope wave 2, `ai.video.ask`, off everywhere): the read behind the
 * assistant's `video_match_events` tool. A match's EVENT LIST and per-player stats — kinds, times,
 * track ids, pitch positions, numbers with their confidence — never a frame, an image or the
 * video. The coach of the fixture's team only (competition's answer, as the caller; anyone else,
 * in this academy or another, gets not_found). A track carries an athlete only when a coach
 * confirmed it and the athlete still has a video analysis consent; the assistant then applies the
 * child's AI consent before anything reaches a model. Only such a track keeps its shirt number and
 * its metrics in the answer: an unconfirmed track (maybe a child whose guardian said no) and the
 * opponents (no consent here) come back as a side and a role only (DPIA §6). Off: not_found.
 */

const MAX_EVENTS = 2000;

export const videoMatchEvents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/match-events" },
  async (req: { fixtureId: string }): Promise<VideoMatchEventsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireVideoOn(a);
      if (!(await config.capabilityFlag({ key: "ai.video.ask" }, { authData: a })).on)
        throw APIError.notFound(NOT_FOUND);
      fromPublicId("fixture", req.fixtureId);
      const f = await coachedFixture(a, req.fixtureId);
      const statsOn = await playerStatsOn(a);
      const found = await withTenant(await getOrm(), a, async (em) => {
        const m = await em.findOne(VideoMatchRow, {
          fixtureId: f.fixtureId as never,
          teamId: f.teamId as never,
          status: { $in: ["review", "approved"] },
        });
        if (!m) return null;
        const ids = await em.find(
          VideoTrackIdentityRow,
          { matchId: m.id as never },
          { orderBy: { trackId: "asc" } },
        );
        const events = await em.find(
          VideoEventRow,
          { matchId: m.id as never, removedAt: null },
          { orderBy: { tMs: "asc" }, limit: MAX_EVENTS },
        );
        const total = await em.count(VideoEventRow, { matchId: m.id as never, removedAt: null });
        const metrics = await em.find(VideoPlayerMetricRow, { matchId: m.id as never });
        return { m, ids, events, total, metrics, ...(await matchResultFacts(em, m.id)) };
      });
      if (!found) return { fixtureId: f.fixtureId, match: null };
      const { m, ids, events, total, metrics, sample, processedIn } = found;
      const firstNames = new Map(
        f.roster.map((r) => [r.athleteId, r.name.split(" ")[0] ?? r.name] as const),
      );
      const consented = await consentedAthletes(
        a,
        ids.filter((t) => t.athleteId).map((t) => t.athleteId as string),
      );
      // Named: confirmed, ours, video-consented, on the roster. Only these keep a number or stats.
      const isNamed = (t: (typeof ids)[number]) =>
        !!t.athleteId &&
        !!t.confirmedAt &&
        t.teamSide === m.teamSide &&
        consented.has(t.athleteId as string) &&
        firstNames.has(t.athleteId as string);
      const namedTracks = new Set(ids.filter(isNamed).map((t) => t.trackId));
      return {
        fixtureId: f.fixtureId,
        match: {
          matchId: m.id,
          sportKey: m.sportKey,
          status: m.status,
          durationS: m.durationS ?? 0,
          tracks: ids.map((t) => {
            const ath = (t.athleteId as string | null) ?? null;
            const named = namedTracks.has(t.trackId);
            return {
              trackId: t.trackId,
              side:
                t.teamSide === m.teamSide
                  ? "ours"
                  : t.teamSide === "home" || t.teamSide === "away"
                    ? "theirs"
                    : "unknown",
              role: t.role,
              shirtNumber: named ? (t.shirtNumber ?? null) : null,
              athleteId: named ? ath : null,
              firstName: named ? firstNames.get(ath!)! : null,
            };
          }),
          events: events.map((e) => ({
            kind: e.kind,
            tMs: e.tMs,
            trackId: e.trackId ?? null,
            xM: e.xM ?? null,
            yM: e.yM ?? null,
            confidence: e.confidence,
          })),
          metrics: metrics
            .filter((x) => namedTracks.has(x.trackId))
            .filter((x) => statsOn || !VIDEO_PLAYER_STATS_METRICS.includes(x.metric as never))
            .map((x) => ({
              trackId: x.trackId,
              metric: x.metric,
              value: x.value,
              confidence: x.confidence,
            })),
          eventsLeftOut: Math.max(0, total - events.length),
          sample,
          processedIn,
        },
      };
    }),
);
