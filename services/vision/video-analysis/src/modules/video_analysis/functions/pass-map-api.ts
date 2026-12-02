// Academorix file contract:
// Purpose: the pass map, pass patterns and quadrant chart of an analysed match, read from the pass events the pipeline already stored.
// Boundary: the coach of the fixture's team only (competition's answer, as the caller), behind video.passMap; reads only, nothing stored; a number or a name only for a track a coach confirmed whose athlete still has a video consent.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import {
  buildPassMap,
  sportVideo,
  videoTokenLabel,
  type PassPlayerInput,
} from "@academorix/domain";
import { api, APIError, type Query } from "encore.dev/api";

import { guard } from "../../../../../../platform/service-kit/errors";
import {
  consentedAthletes,
  passMapOn,
  NOT_FOUND,
} from "../../match_analysis/services/access.service";
import { caller, coachedMatch, type Caller } from "../../match_analysis/actions/api.action";
import { MAX_EVENTS } from "../../match_analysis/actions/events-api.action";
import { VideoEventRow, VideoTrackIdentityRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { isOurs, matchSample } from "../../match_analysis/services/pipeline.service";
import type { VideoPassMapWire } from "./wire.function";

/*
 * Pass map, pass patterns and quadrant chart (ACA-1430, `video.passMap`, off everywhere). No model
 * and nothing new is asked of the worker: the map is `buildPassMap` (domain package) over the
 * match's stored `pass` events, so a coach's corrections on the review timeline show at once.
 *
 * - Who: the coach of the fixture's team (competition's answer, as the caller), the same people who
 *   may read the match's events. Families, athletes and another team's coach get `not_found`; the
 *   flag is checked first, so an academy without it learns nothing about the match.
 * - Names: only a track our side owns that a coach linked to an athlete of the roster who still has
 *   a video consent (re-read on every call) carries a shirt number and a short label. Every other
 *   track of ours is its track id alone. An event with no track (an opponent's pass, a child whose
 *   track was unlinked) is counted, never drawn. No athlete id is on the wire.
 * - When: once the analysis waits for review or is approved (events exist). The optional range
 *   (`fromMs`, `toMs`, inside the video) is for a half or a spell of play.
 */

async function passMapCaller(): Promise<Caller> {
  const a = await caller();
  if (!(await passMapOn(a))) throw APIError.notFound(NOT_FOUND);
  return a;
}

/** A bound of the range: a whole number of milliseconds inside the video, or null. */
function bound(v: number | undefined, durationS: number, label: string): number | null {
  if (v === undefined) return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > durationS * 1000)
    throw APIError.invalidArgument(`${label} must be inside the match video`);
  return n;
}

/** The pass map of a match the caller coaches. */
export async function passMapFor(
  a: Caller,
  id: string,
  range: { fromMs?: number; toMs?: number } = {},
): Promise<VideoPassMapWire> {
  const { m, fixture } = await coachedMatch(a, id);
  if (m.status !== "review" && m.status !== "approved")
    throw APIError.failedPrecondition("The analysis isn't ready yet");
  const durationS = m.durationS ?? 0;
  const fromMs = bound(range.fromMs, durationS, "fromMs");
  const toMs = bound(range.toMs, durationS, "toMs");
  if (fromMs !== null && toMs !== null && fromMs > toMs)
    throw APIError.invalidArgument("fromMs must not be after toMs");

  const { ids, events, sample } = await withTenant(await getOrm(), a, async (em) => ({
    ids: await em.find(VideoTrackIdentityRow, { matchId: m.id }),
    events: await em.find(
      VideoEventRow,
      { matchId: m.id, kind: "pass", removedAt: null },
      { orderBy: { tMs: "asc" }, limit: MAX_EVENTS },
    ),
    sample: await matchSample(em, m.id),
  }));

  const names = new Map(fixture.roster.map((r) => [r.athleteId, r.name]));
  const linked: string[] = [];
  for (const t of ids) if (isOurs(m, t) && t.athleteId) linked.push(t.athleteId);
  const consented = await consentedAthletes(a, linked);
  const players: PassPlayerInput[] = ids
    .filter((t) => isOurs(m, t))
    .map((t) => {
      const who = t.athleteId ?? null;
      const name = who !== null && t.confirmedAt && consented.has(who) ? names.get(who) : undefined;
      return {
        trackId: t.trackId,
        number: name === undefined ? null : (t.shirtNumber ?? null),
        label: name === undefined ? "" : videoTokenLabel(name),
      };
    });

  const pitch =
    m.pitchLengthM && m.pitchWidthM
      ? { lengthM: m.pitchLengthM, widthM: m.pitchWidthM }
      : sportVideo(m.sportKey).pitch;
  return {
    matchId: m.id,
    sportKey: m.sportKey,
    sample,
    ...buildPassMap({
      pitch,
      events: events.map((e) => ({
        tMs: e.tMs,
        trackId: e.trackId ?? null,
        xM: e.xM ?? null,
        yM: e.yM ?? null,
        confidence: e.confidence,
      })),
      players,
      fromMs,
      toMs,
    }),
  };
}

/** A match's pass map, patterns and quadrant chart (the team's coach; `video.passMap`). */
export const videoPassMap = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches/:id/pass-map" },
  async (req: {
    id: string;
    fromMs?: Query<number>;
    toMs?: Query<number>;
  }): Promise<VideoPassMapWire> =>
    guard(async () => {
      const a = await passMapCaller();
      return passMapFor(a, req.id, { fromMs: req.fromMs, toMs: req.toMs });
    }),
);
