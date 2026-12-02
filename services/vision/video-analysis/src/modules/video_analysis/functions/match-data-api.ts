// Academorix file contract:
// Purpose: the match-data read model (periods, per-player numbers per period, us against them, the pass network) and the coach's marking of the periods.
// Boundary: coach of the fixture's team only (competition's answer, as the caller); behind `video.analysis.matchData` (off: not_found); our side's tracks only, a name only for a track linked to a still-consented player; an opponent's events are counts with no track; periods can be marked only while the match is in review.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import { videoConfident, videoMatchDataSupport, videoPeriodAt } from "@academorix/domain";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "../../../../../../platform/service-kit/errors";
import {
  consentedAthletes,
  dataPlatformOn,
  matchDataOn,
  NOT_FOUND,
} from "../../match_analysis/services/access.service";
import {
  caller,
  coachedMatch,
  once,
  scopeOf,
  type Caller,
} from "../../match_analysis/actions/api.action";
import { recordAudit } from "./audit-publish.function";
import { stillInReview, playerTracks } from "../../match_analysis/actions/events-api.action";
import { VideoEventRow, VideoMatchRow, type VideoMatch } from "../../../database/entities/entities";
import { VideoMatchPeriodRow, VideoPeriodMetricRow } from "./match-data-entities";
import { passNetwork, teamFigures } from "./match-data-figures";
import { periodMarksReason } from "./match-data-rules";
import { getOrm } from "../../../database/orm";
import { matchResultFacts } from "../../match_analysis/services/pipeline.service";
import { reindexAfterChange } from "./search";
import { requestRecompute } from "./tracking-jobs";
import type {
  VideoMatchDataSupportWire,
  VideoMatchDataWire,
  VideoPeriodWire,
} from "./wire.function";

/*
 * Match data (`video.analysis.matchData`, ACA-2829). One read for the analytics boards: the periods,
 * the per-player numbers for each, the two teams' counts and the pass network, all from what the
 * pipeline produced and a coach reviewed. Every figure comes with its confidence; an event of the
 * other side is a count with no track; a name is shown only for a track linked to a player who still
 * has a video consent (re-read on every call).
 *
 * Marking the periods is the coach's word on a detected break: the marks replace the periods, every
 * event's period is worked out again, and the per-period numbers (computed against the old marks)
 * are dropped until a new analysis recomputes them (the whole-match numbers stay).
 */

/** The flag on, else not_found (the endpoints do not exist for this academy). */
export async function requireMatchDataOn(a: Caller): Promise<void> {
  if (!(await matchDataOn(a))) throw APIError.notFound(NOT_FOUND);
}

const periodWire = (p: {
  idx: number;
  startMs: number;
  endMs: number;
  source: string;
  confidence: number;
}): VideoPeriodWire => ({
  index: p.idx,
  startMs: p.startMs,
  endMs: p.endMs,
  source: p.source === "coach" ? "coach" : "detected",
  confidence: p.confidence,
  reviewState: p.source === "coach" ? "confirmed" : "needs_review",
});

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** What the pipeline produces for the sport, as the wire says it (a plain copy of the domain's answer). */
const supportWire = (sportKey: string): VideoMatchDataSupportWire => {
  const s = videoMatchDataSupport(sportKey);
  return { ...s, setPieces: [...s.setPieces] };
};

/** The match-data read for one match, inside the caller's tenant transaction. */
async function matchDataWire(
  em: Em,
  m: VideoMatch,
  tracks: VideoMatchDataWire["tracks"],
): Promise<VideoMatchDataWire> {
  const periods = await em.find(
    VideoMatchPeriodRow,
    { matchId: m.id },
    { orderBy: { idx: "asc" } },
  );
  const rows = await em.find(
    VideoPeriodMetricRow,
    { matchId: m.id },
    { orderBy: [{ trackId: "asc" }, { period: "asc" }, { metric: "asc" }] },
  );
  const events = await em.find(VideoEventRow, { matchId: m.id, removedAt: null });
  const indexes = periods.map((p) => p.idx);
  const hasWhole = rows.some((r) => r.period === 0);
  const hasPer = rows.some((r) => r.period > 0);
  return {
    matchId: m.id,
    sportKey: m.sportKey,
    teamSide: m.teamSide,
    durationS: m.durationS ?? null,
    support: supportWire(m.sportKey),
    periods: periods.map(periodWire),
    periodsEditable: m.status === "review",
    periodMetricsPending: periods.length > 0 && hasWhole && !hasPer,
    tracks,
    playerMetrics: rows.map((r) => ({
      trackId: r.trackId,
      period: r.period,
      metric: r.metric,
      value: r.value,
      confidence: r.confidence,
      confident: videoConfident(r.confidence),
    })),
    teams: teamFigures(events, m.teamSide, indexes),
    passEdges: passNetwork(events, indexes),
    ...(await matchResultFacts(em, m.id)),
  };
}

/** The periods, per-player numbers per period, both teams' counts and the pass network of a match. */
export const videoMatchData = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/matches/:id/match-data",
  },
  async ({ id }: { id: string }): Promise<VideoMatchDataWire> =>
    guard(async () => {
      const a = await caller();
      await requireMatchDataOn(a);
      const { m, fixture } = await coachedMatch(a, id);
      const consented = await consentedAthletes(
        a,
        fixture.roster.map((r) => r.athleteId),
      );
      return withTenant(await getOrm(), a, async (em) =>
        matchDataWire(em, m, await playerTracks(em, m, fixture.roster, consented)),
      );
    }),
);

/**
 * A coach marks the periods (halves, quarters) of the match video: in order, inside the video, no
 * overlap. Replaces the periods (a detected break included), works out every event's period again and
 * drops the per-period numbers made against the old marks (the whole-match numbers stay; a new
 * analysis, which is told the marks, recomputes them). Only while the match is in review.
 */
export const setMatchPeriods = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/video/matches/:id/periods" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    periods: { startMs: number; endMs: number }[];
  }): Promise<VideoMatchDataWire> =>
    guard(async () => {
      const a = await caller();
      await requireMatchDataOn(a);
      const { m, fixture } = await coachedMatch(a, req.id);
      if (m.status !== "review")
        throw APIError.failedPrecondition(
          "Periods can be marked while the analysis waits for your review",
        );
      const why = periodMarksReason(req.periods, m.durationS);
      if (why) throw APIError.invalidArgument(why);
      return once(a, `setMatchPeriods:${m.id}`, req.idempotencyKey, async () => {
        const consented = await consentedAthletes(
          a,
          fixture.roster.map((r) => r.athleteId),
        );
        const wire = await withTenant(await getOrm(), a, async (em) => {
          await stillInReview(em, m);
          const now = new Date();
          await em.nativeDelete(VideoMatchPeriodRow, { matchId: m.id });
          const marks = req.periods.map((p, i) => ({
            index: i + 1,
            startMs: p.startMs,
            endMs: p.endMs,
          }));
          for (const p of marks)
            em.create(VideoMatchPeriodRow, {
              id: newPublicId("videoMatchPeriod"),
              tenantId: a.tenantID,
              matchId: m.id,
              idx: p.index,
              startMs: p.startMs,
              endMs: p.endMs,
              source: "coach",
              confidence: 1,
              setBy: a.userID,
              setAt: now,
            });
          // The periods the numbers were computed against are gone; the whole match (0) stays.
          await em.nativeDelete(VideoPeriodMetricRow, {
            matchId: m.id,
            period: { $gt: 0 },
          });
          for (const e of await em.find(VideoEventRow, { matchId: m.id }))
            e.period = videoPeriodAt(marks, e.tMs);
          await em.flush();
          await recordAudit(a, a.tenantID, {
            action: "video_match.periods_set",
            scopePath: scopeOf(a),
            target: { type: "video_match", id: m.id, label: "match video" },
            changes: [{ field: "periods", after: marks.length, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          const fresh = await em.findOneOrFail(VideoMatchRow, { id: m.id });
          return matchDataWire(em, fresh, await playerTracks(em, fresh, fixture.roster, consented));
        });
        // The data platform (ADR 0080, flag on): every event's text changed, and a recompute from the
        // tracking file gives the numbers per period against the new marks without a new analysis.
        await reindexAfterChange(a, String(m.id), { all: true });
        if (await dataPlatformOn(a)) await requestRecompute(a, m);
        return wire;
      });
    }),
);
