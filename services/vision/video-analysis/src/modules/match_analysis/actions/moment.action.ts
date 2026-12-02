import { withTenant } from "@academorix/db";
import {
  sportVideo,
  videoMomentBoard,
  videoMomentPlacements,
  videoMomentSurface,
  type VideoMomentTrack,
} from "@academorix/domain";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { studio } from "~encore/clients";

import { guard } from "#lib/errors";
import { consentedAthletes, studioMomentOn, NOT_FOUND } from "../services/access.service";
import { caller, coachedMatch, once, scopeOf, type Caller } from "./api.action";
import { recordAudit } from "../../video_analysis/functions/audit-publish.function";
import {
  VideoEventRow,
  VideoTrackIdentityRow,
  VideoTrackPathRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { matchResultFacts } from "../services/pipeline.service";
import {
  mayLeaveVideoAnalysis,
  SAMPLE_MOMENT_REFUSED,
} from "../../sample/functions/sample-result.function";
import type {
  VideoMomentBoardWire,
  VideoMomentWire,
} from "../../video_analysis/functions/wire.function";

/*
 * "Open this moment in Coach Studio" (AI scope wave 2, `video.studioMoment`, off everywhere). The
 * team's coach pauses the match video (their own copy, in their own browser) or picks a time, and
 * gets a new Coach Studio board with every tracked player and the ball where they were at that
 * moment. No model is involved: positions come from the job's sampled paths (stored only while
 * the flag was on), the mapping is `videoMomentBoard` in the domain package.
 *
 * - Who: the coach of the fixture's team (competition's answer, as the caller) for the read; the
 *   board itself is created through Coach Studio's own `saveStudioBoard` AS THE CALLER, so Studio's
 *   permissions decide too (`studio.team.edit` on that team).
 * - Names: in the preview (`matchMoment`) a placement carries an athlete only for a coach-confirmed
 *   track whose athlete is on our roster and still has a video analysis consent (re-read now);
 *   everyone else is a shirt number. The opponents are never named. The Studio board is a copy
 *   that lives on in Studio, where a later consent withdrawal can't reach it, so it names nobody:
 *   every token is a shirt number (or blank) with no athlete id. A coach may assign athletes on
 *   the board themself, as on any Studio board.
 * - Off: both endpoints answer not_found (and no paths were stored to begin with).
 * - Sample (the demo engine's result, `sample-result.ts`): the preview shows it labelled, the open
 *   is refused with the reason. A board lives on in Studio with no "Sample result" label, so demo
 *   positions would read as a real moment there.
 */

const MAX_KEY_MOMENTS = 30;

async function momentCaller(): Promise<Caller> {
  const a = await caller();
  if (!(await studioMomentOn(a))) throw APIError.notFound(NOT_FOUND);
  return a;
}

/** The placements at `tMs` for a match the caller coaches. */
async function momentFor(a: Caller, id: string, tMsRaw: number) {
  const { m, fixture } = await coachedMatch(a, id);
  if (m.status !== "review" && m.status !== "approved")
    throw APIError.failedPrecondition("The analysis isn't ready yet");
  const durationS = m.durationS ?? 0;
  const tMs = Math.round(Number(tMsRaw));
  if (!Number.isFinite(tMs) || tMs < 0 || tMs > durationS * 1000)
    throw APIError.invalidArgument("Pick a moment inside the match video");
  const { ids, paths, shots, facts } = await withTenant(await getOrm(), a, async (em) => ({
    ids: await em.find(VideoTrackIdentityRow, { matchId: m.id as never }),
    facts: await matchResultFacts(em, m.id),
    paths: await em.find(VideoTrackPathRow, { matchId: m.id as never }),
    shots: await em.find(
      VideoEventRow,
      { matchId: m.id as never, kind: "shot", removedAt: null },
      { orderBy: { tMs: "asc" }, limit: MAX_KEY_MOMENTS },
    ),
  }));
  if (!paths.length)
    throw APIError.failedPrecondition(
      "This analysis has no player positions: analyse the match again to open a moment",
    );
  const names = new Map(fixture.roster.map((r) => [r.athleteId, r.name]));
  const consented = await consentedAthletes(
    a,
    ids.filter((t) => t.athleteId).map((t) => t.athleteId as string),
  );
  const tracks: VideoMomentTrack[] = ids.map((t) => {
    const ath = (t.athleteId as string | null) ?? null;
    const named =
      ath && t.confirmedAt && t.teamSide === m.teamSide && consented.has(ath) && names.has(ath);
    return {
      trackId: t.trackId,
      teamSide: t.teamSide,
      role: t.role,
      shirtNumber: t.shirtNumber ?? null,
      athlete: named ? { id: ath, name: names.get(ath)! } : null,
    };
  });
  const { placements, leftOut } = videoMomentPlacements({
    ourSide: m.teamSide,
    tracks,
    paths: paths.map((p) => ({ trackId: p.trackId, stepMs: p.stepMs, xy: p.xy })),
    tMs,
  });
  const pitch =
    m.pitchLengthM && m.pitchWidthM
      ? { lengthM: m.pitchLengthM, widthM: m.pitchWidthM }
      : sportVideo(m.sportKey).pitch;
  return {
    m,
    fixture,
    view: {
      matchId: m.id,
      tMs,
      durationS,
      sportKey: m.sportKey,
      pitch,
      surfaceId: videoMomentSurface(m.sportKey, pitch),
      placements,
      leftOut,
      keyMoments: shots.map((e) => ({ tMs: e.tMs, kind: e.kind })),
      sample: facts.sample,
      processedIn: facts.processedIn,
    } satisfies VideoMomentWire,
  };
}

/** Who is where at a moment of the match (the coach's preview before opening it in Studio). */
export const matchMoment = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches/:id/moment" },
  async (req: { id: string; tMs: Query<number> }): Promise<VideoMomentWire> =>
    guard(async () => {
      const a = await momentCaller();
      return (await momentFor(a, req.id, req.tMs)).view;
    }),
);

/**
 * A new Coach Studio board for the team with every tracked player and the ball at that moment,
 * created through Studio as the coach. `title` is the coach's words (the app's localised
 * "Match moment 12:34").
 */
export const openMomentInStudio = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/moment/board",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    tMs: number;
    title: string;
  }): Promise<VideoMomentBoardWire> =>
    guard(async () => {
      const a = await momentCaller();
      const title = String(req.title ?? "")
        .trim()
        .slice(0, 80);
      if (title.length < 2) throw APIError.invalidArgument("Give the board a title");
      const { m, fixture, view } = await momentFor(a, req.id, req.tMs);
      if (!mayLeaveVideoAnalysis(view.sample))
        throw APIError.failedPrecondition(SAMPLE_MOMENT_REFUSED);
      const board = videoMomentBoard({
        sportKey: m.sportKey,
        pitch: view.pitch,
        // Numbers only on the copy: no athlete id or name leaves video-analysis for Studio.
        placements: view.placements.map((p) => ({ ...p, athleteId: null, label: "" })),
      });
      if (!board) throw APIError.failedPrecondition("This sport has no Coach Studio field board");
      return once(a, "openMomentInStudio", req.idempotencyKey, async () => {
        const saved = await studio.saveStudioBoard(
          {
            idempotencyKey: `vm-${req.idempotencyKey}`,
            title,
            sportKey: m.sportKey,
            teamId: fixture.teamId,
            content: board.content as never,
            sharedWithAthletes: false,
            // Studio keeps it with the team's staff: it can never be shared with athletes.
            origin: "video",
          },
          { authData: a },
        );
        await recordAudit(a, a.tenantID, {
          action: "video_match.moment_opened",
          scopePath: scopeOf(a),
          target: { type: "video_match", id: m.id, label: "match moment" },
          changes: [
            { field: "boardId", after: saved.id, class: "internal" },
            { field: "tMs", after: view.tMs, class: "internal" },
            { field: "placed", after: board.content.tokens.length, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return {
          boardId: saved.id,
          title: saved.title,
          placed: board.content.tokens.length,
          leftOut: view.leftOut,
        };
      });
    }),
);
