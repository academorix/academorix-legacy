// Academorix file contract:
// Purpose: proves the match data for the Vision analytics (ACA-2829) end to end: behind its flag, stored from a result with opponents anonymous and only our side's tracks measured, read as periods / us against them / the pass network, reviewed and corrected by the coach, tagged and put in playlists, and forgotten for a player who is excluded or whose consent ends.
// Boundary: encore test world of video-analysis with a stub runner (no provider, no GPU); the match data never carries an athlete id, a frame or a face.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1, type VideoResultV1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "../../../../platform/service-kit/testing";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { coachedFixture } from "../modules/match_analysis/services/access.service";
import { VideoEventRow, VideoMatchRow } from "../database/entities/entities";
import { onConsentChanged } from "../modules/match_analysis/actions/internal.action";
import {
  VideoMatchPeriodRow,
  VideoPeriodMetricRow,
  VideoPlaylistRow,
  VideoTagMarkRow,
  VideoTagRow,
} from "../modules/video_analysis/functions/match-data-entities";
import { getOrm } from "../database/orm";
import { jobSpecFor, startWorkflow } from "../modules/match_analysis/services/pipeline.service";
import type { VideoJobRunner } from "../modules/match_analysis/services/runner.service";
import { asRealEngineResult, setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * Match data (`video.analysis.matchData`). The fake result's home tracks are ours (t1 the goalkeeper,
 * t2 shirt 4 = P3 who is consented, t3..t6 the rest); t7..t12 are the other side and t13 the referee.
 * P0 (shirt 1, t1) has no video consent: an anonymous track that is measured during review and then
 * excluded at approval ("recorded but never measured or named").
 */

const FLAG = "video.analysis.matchData";

let w: VideoWorld;
let w2: VideoWorld;
let matchId = "";
const as = () => ({ authData: w.coach });
const coach = () => ({ ...w.coach, tenantID: w.tenantId });

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
      return e.code;
    return String(e);
  }
};

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`missing ${what}`);
  return value;
}

/** A runner that answers at once with the given result (the fake's name, so it meters as fake). */
const stubRunner = (result: unknown): VideoJobRunner => ({
  name: "fake",
  needsLocalVideo: false,
  run: () => Promise.resolve({ kind: "done", result }),
});
const rfdetrStub: VideoJobRunner = { ...stubRunner(null), name: "rfdetr" };

/** The fake result with match data: periods, passes with detail, a press, a set piece, numbers per period. */
function enriched(): VideoResultV1 {
  const r: VideoResultV1 = structuredClone(VIDEO_FAKE_RESULT_V1);
  r.periods = [
    { index: 1, startMs: 0, endMs: 290_000, source: "spec", confidence: 1 },
    { index: 2, startMs: 310_000, endMs: 600_000, source: "detected", confidence: 0.6 },
  ];
  r.events.push(
    // Ours: t2 to t4, and t2 to t1 (P0, no consent), and t4 to t2.
    {
      kind: "pass",
      tMs: 20_300,
      trackId: "t2",
      xM: 20,
      yM: 10,
      confidence: 0.75,
      side: "home",
      period: 1,
      receiverTrackId: "t4",
      endXM: 30,
      endYM: 14,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
    },
    {
      kind: "pass",
      tMs: 22_300,
      trackId: "t2",
      xM: 24,
      yM: 12,
      confidence: 0.75,
      side: "home",
      period: 1,
      receiverTrackId: "t1",
      endXM: 10,
      endYM: 20,
      direction: "backward",
      outcome: "complete",
      detailConfidence: 0.7,
    },
    {
      kind: "pass",
      tMs: 26_300,
      trackId: "t4",
      xM: 30,
      yM: 14,
      confidence: 0.75,
      side: "home",
      period: 1,
      receiverTrackId: "t2",
      endXM: 36,
      endYM: 16,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
    },
    // Theirs: a completed pass to a team-mate (anonymous), an incomplete one, a press.
    {
      kind: "pass",
      tMs: 23_300,
      trackId: "t8",
      xM: 40,
      yM: 10,
      confidence: 0.75,
      side: "away",
      period: 1,
      receiverTrackId: "t9",
      endXM: 35,
      endYM: 12,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
    },
    {
      kind: "pass",
      tMs: 24_300,
      trackId: "t8",
      xM: 38,
      yM: 10,
      confidence: 0.6,
      side: "away",
      period: 1,
      endXM: 33,
      endYM: 12,
      outcome: "incomplete",
      detailConfidence: 0.5,
    },
    {
      kind: "press",
      tMs: 25_300,
      trackId: "t9",
      xM: 30,
      yM: 20,
      confidence: 0.9,
      side: "away",
      period: 1,
      pressers: 2,
      detailConfidence: 0.85,
    },
    // Ours: a corner that led to a shot, in the second half.
    {
      kind: "set_piece",
      tMs: 400_300,
      trackId: "t2",
      xM: 0.5,
      yM: 0.5,
      confidence: 0.5,
      side: "home",
      period: 2,
      setPiece: "corner",
      outcome: "shot",
      detailConfidence: 0.5,
    },
  );
  r.periodMetrics = [
    // Ours: t1 (P0, unconsented), t2 (P3), t4.
    { trackId: "t1", period: 0, metric: "distance_m", value: 4000, confidence: 0.9 },
    { trackId: "t1", period: 1, metric: "distance_m", value: 2000, confidence: 0.9 },
    { trackId: "t2", period: 0, metric: "distance_m", value: 9000, confidence: 0.9 },
    { trackId: "t2", period: 1, metric: "distance_m", value: 4400, confidence: 0.9 },
    { trackId: "t2", period: 2, metric: "distance_m", value: 4600, confidence: 0.9 },
    { trackId: "t2", period: 0, metric: "presses", value: 1, confidence: 0.9 },
    { trackId: "t4", period: 0, metric: "passes_received", value: 2, confidence: 0.7 },
    // Not ours: an opponent and the referee keep no number.
    { trackId: "t8", period: 0, metric: "distance_m", value: 8000, confidence: 0.9 },
    { trackId: "t13", period: 0, metric: "minutes_on_pitch", value: 10, confidence: 0.9 },
  ];
  return r;
}

const eventAt = async (tMs: number, kind?: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOne(VideoEventRow, { matchId, tMs, ...(kind ? { kind } : {}) }),
  );

const ingest = async () => {
  const fixture = await coachedFixture(coach(), w.fixtureId);
  await startWorkflow(coach(), matchId, fixture, stubRunner(enriched()));
};

beforeAll(async () => {
  w = await videoWorld("vmd");
  w2 = await videoWorld("vmd2");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  await setTenantFlag(w2.tenantId, "video.analysis", true);
  await setTenantFlag(w2.tenantId, FLAG, true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  matchId = m.id;
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: matchId, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts) {
    const res = await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
    if (res.status !== 200) throw new Error(`part upload answered ${res.status}`);
  }
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
  if (done.status !== "review") throw new Error(`the fake run left the match ${done.status}`);
});
afterAll(async () => {
  for (const t of [w.tenantId, w2.tenantId])
    for (const k of ["video.analysis", FLAG]) await setTenantFlag(t, k, null);
});

describe("video.analysis.matchData off (the default)", () => {
  it("drops a result's match data: nothing stored, nothing shown, every endpoint is not_found", async () => {
    await ingest();
    const stored = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
      periods: await em.count(VideoMatchPeriodRow, { matchId }),
      numbers: await em.count(VideoPeriodMetricRow, { matchId }),
      withDetail: await em.count(VideoEventRow, { matchId, outcome: { $ne: null } }),
      withSide: await em.count(VideoEventRow, { matchId, side: { $ne: null } }),
    }));
    expect(stored).toEqual({ periods: 0, numbers: 0, withDetail: 0, withSide: 0 });
    for (const call of [
      video_analysis.videoMatchData({ id: matchId }, as()),
      video_analysis.videoLibrary({ id: matchId }, as()),
      video_analysis.setMatchPeriods(
        { idempotencyKey: idem(), id: matchId, periods: [{ startMs: 0, endMs: 1000 }] },
        as(),
      ),
      video_analysis.createVideoTag(
        { idempotencyKey: idem(), id: matchId, presetKey: "good_play" },
        as(),
      ),
    ])
      expect(await code(call)).toBe("not_found");
    const t = await video_analysis.videoEvents({ id: matchId }, as());
    expect(t.events.every((e) => e.side === null && e.period === null && e.outcome === null)).toBe(
      true,
    );
  });

  it("asks the worker for nothing: the job spec has no matchData", async () => {
    const fixture = await coachedFixture(coach(), w.fixtureId);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { id: matchId, objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      fixture,
      rfdetrStub,
    );
    expect("matchData" in spec).toBe(false);
  });
});

describe("video.analysis.matchData on", () => {
  beforeAll(async () => {
    await setTenantFlag(w.tenantId, FLAG, true);
    await ingest();
  });

  it("stores the periods, the sides and the pass detail, and the receiver only between two of our tracks", async () => {
    const lost = must(await eventAt(22_300), "the pass to P0's track");
    expect(lost).toMatchObject({ trackId: "t2", receiverTrackId: "t1", side: "home", period: 1 });
    const first = must(await eventAt(20_300), "t2 to t4");
    expect(first).toMatchObject({
      receiverTrackId: "t4",
      endXM: 30,
      endYM: 14,
      direction: "forward",
      outcome: "complete",
      detailConfidence: 0.7,
    });
    // The other side's pass: anonymous (no track, no receiver); its place, side and end stay.
    const theirs = must(await eventAt(23_300), "their pass");
    expect(theirs).toMatchObject({ trackId: null, receiverTrackId: null, side: "away", endXM: 35 });
    const theirsLost = must(await eventAt(24_300), "their incomplete pass");
    expect(theirsLost).toMatchObject({
      trackId: null,
      outcome: "incomplete",
      receiverTrackId: null,
    });
    const periods = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoMatchPeriodRow, { matchId }, { orderBy: { idx: "asc" } }),
    );
    expect(periods.map((p) => [p.idx, p.source, p.confidence])).toEqual([
      [1, "coach", 1],
      [2, "detected", 0.6],
    ]);
  });

  it("a press and a set piece are stored below the family floor, a press by an opponent with no track", async () => {
    const press = must(await eventAt(25_300, "press"), "the press");
    expect(press).toMatchObject({ trackId: null, side: "away", pressers: 2 });
    expect(press.confidence).toBeLessThanOrEqual(0.6);
    expect(press.detailConfidence).toBeLessThanOrEqual(0.6);
    const corner = must(await eventAt(400_300, "set_piece"), "the corner");
    expect(corner).toMatchObject({ trackId: "t2", setPiece: "corner", outcome: "shot", period: 2 });
    expect(corner.confidence).toBeLessThan(0.7);
  });

  it("keeps the numbers per period for our side's tracks only", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoPeriodMetricRow, { matchId }),
    );
    const tracks = new Set(rows.map((r) => r.trackId));
    expect([...tracks].sort()).toEqual(["t1", "t2", "t4"]);
    expect(
      rows.find((r) => r.trackId === "t2" && r.metric === "presses")?.confidence,
    ).toBeLessThanOrEqual(0.6);
  });

  it("reads as periods, us against them and the pass network, with no athlete anywhere", async () => {
    const d = await video_analysis.videoMatchData({ id: matchId }, as());
    expect(d.support.press).toBe(true);
    expect(d.support.expectedGoals).toBe(false);
    expect(d.periods.map((p) => [p.index, p.source, p.reviewState])).toEqual([
      [1, "coach", "confirmed"],
      [2, "detected", "needs_review"],
    ]);
    expect(d.periodsEditable).toBe(true);
    expect(d.periodMetricsPending).toBe(false);
    const row = (side: "ours" | "theirs", period: number) =>
      must(
        d.teams.find((t) => t.side === side && t.period === period),
        `${side} ${period}`,
      );
    expect(row("ours", 0)).toMatchObject({ passesComplete: 3, passesIncomplete: 0, presses: 0 });
    expect(row("theirs", 0)).toMatchObject({ passesComplete: 1, passesIncomplete: 1, presses: 1 });
    expect(row("ours", 2).setPieces).toEqual([{ type: "corner", count: 1 }]);
    expect(row("theirs", 0).needsReview).toBeGreaterThan(0);
    expect(d.passEdges.filter((e) => e.period === 0)).toEqual(
      expect.arrayContaining([
        { fromTrackId: "t2", toTrackId: "t4", period: 0, count: 1 },
        { fromTrackId: "t2", toTrackId: "t1", period: 0, count: 1 },
        { fromTrackId: "t4", toTrackId: "t2", period: 0, count: 1 },
      ]),
    );
    // Only our side's tracks are listed; an opponent never appears as a track.
    expect(d.tracks.every((t) => ["t1", "t2", "t3", "t4", "t5", "t6"].includes(t.trackId))).toBe(
      true,
    );
    expect(d.playerMetrics.every((m) => ["t1", "t2", "t4"].includes(m.trackId))).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/athlete/i);
    expect(typeof d.sample).toBe("boolean");
  });

  it("the timeline carries each event's side as ours / theirs, its review state and a pass's length", async () => {
    const t = await video_analysis.videoEvents({ id: matchId }, as());
    const pass = must(
      t.events.find((e) => e.tMs === 20_300 && e.kind === "pass"),
      "the pass",
    );
    expect(pass).toMatchObject({
      side: "ours",
      period: 1,
      receiverTrackId: "t4",
      direction: "forward",
      reviewState: "detected",
    });
    expect(pass.lengthM).toBeCloseTo(Math.hypot(10, 4), 1);
    const press = must(
      t.events.find((e) => e.kind === "press"),
      "the press",
    );
    expect(press).toMatchObject({ side: "theirs", trackId: null, reviewState: "needs_review" });
    const corner = must(
      t.events.find((e) => e.kind === "set_piece"),
      "the corner",
    );
    expect(corner).toMatchObject({
      setPiece: "corner",
      outcome: "shot",
      reviewState: "needs_review",
    });
  });

  it("only the fixture's coach reads it", async () => {
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(await code(video_analysis.videoMatchData({ id: matchId }, { authData: who }))).toBe(
        "not_found",
      );
  });

  it("the job spec asks for the sport's rules and, once a coach marked them, the coach's periods", async () => {
    const fixture = await coachedFixture(coach(), w.fixtureId);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { id: matchId, objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      fixture,
      rfdetrStub,
    );
    expect(spec.matchData).toMatchObject({
      periods: [{ startMs: 0, endMs: 290_000 }],
      expectedPeriods: 2,
      setPieces: ["corner", "free_kick", "throw_in", "penalty", "goal_kick", "kick_off"],
      press: { radiusM: 5, minS: 1.5, minPressers: 2 },
    });
    expect(JSON.stringify(spec.matchData)).not.toMatch(/athlete|name|url/i);
  });
});

describe("marking the periods", () => {
  it("refuses what the video cannot hold, and anyone but the coach", async () => {
    const put = (periods: { startMs: number; endMs: number }[], who = as()) =>
      video_analysis.setMatchPeriods({ idempotencyKey: idem(), id: matchId, periods }, who);
    expect(await code(put([]))).toBe("invalid_argument");
    expect(await code(put([{ startMs: 5, endMs: 5 }]))).toBe("invalid_argument");
    expect(await code(put([{ startMs: 0, endMs: 700_000 }]))).toBe("invalid_argument");
    expect(
      await code(
        put([
          { startMs: 0, endMs: 100 },
          { startMs: 50, endMs: 200 },
        ]),
      ),
    ).toBe("invalid_argument");
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(await code(put([{ startMs: 0, endMs: 1000 }], { authData: who }))).toBe("not_found");
  });

  it("replaces the periods, works out every event's period again and drops the numbers made against the old marks", async () => {
    const input = {
      idempotencyKey: idem(),
      id: matchId,
      periods: [
        { startMs: 0, endMs: 24_000 },
        { startMs: 24_300, endMs: 600_000 },
      ],
    };
    const d = await video_analysis.setMatchPeriods(input, as());
    expect(d.periods.map((p) => [p.index, p.source, p.confidence, p.reviewState])).toEqual([
      [1, "coach", 1, "confirmed"],
      [2, "coach", 1, "confirmed"],
    ]);
    // The whole-match numbers stay; the per-period ones are pending a new analysis.
    expect(d.periodMetricsPending).toBe(true);
    expect(d.playerMetrics.every((m) => m.period === 0)).toBe(true);
    expect(must(await eventAt(20_300, "pass"), "t2 to t4").period).toBe(1);
    expect(must(await eventAt(26_300, "pass"), "t4 to t2").period).toBe(2);
    // The same request again answers the same and changes nothing more.
    const again = await video_analysis.setMatchPeriods(input, as());
    expect(again.periods).toEqual(d.periods);
    // The next analysis is told the marks.
    const fixture = await coachedFixture(coach(), w.fixtureId);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { id: matchId, objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      fixture,
      rfdetrStub,
    );
    expect(spec.matchData?.periods).toEqual([
      { startMs: 0, endMs: 24_000 },
      { startMs: 24_300, endMs: 600_000 },
    ]);
  });
});

describe("the coach corrects an event's match data", () => {
  const update = (eventId: string, over: Record<string, unknown>) =>
    video_analysis.updateVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId, ...over },
      as(),
    );

  it("changes a pass's receiver to another of our tracks and confirms the event; an opponent can't receive", async () => {
    const pass = must(await eventAt(20_300, "pass"), "t2 to t4");
    expect(await code(update(pass.id, { receiverTrackId: "t8" }))).toBe("failed_precondition");
    expect(await code(update(pass.id, { receiverTrackId: "t2" }))).toBe("invalid_argument");
    expect(await code(update(pass.id, { outcome: "incomplete", receiverTrackId: "t3" }))).toBe(
      "invalid_argument",
    );
    const fixed = await update(pass.id, { receiverTrackId: "t3" });
    expect(fixed).toMatchObject({
      receiverTrackId: "t3",
      source: "coach_corrected",
      confidence: 1,
      reviewState: "confirmed",
      detailConfidence: 1,
    });
  });

  it("a new kind drops the match data of the old one", async () => {
    const pass = must(await eventAt(26_300, "pass"), "t4 to t2");
    const shot = await update(pass.id, { kind: "shot" });
    expect(shot).toMatchObject({ kind: "shot", receiverTrackId: null, endXM: null, outcome: null });
  });

  it("adds a set piece with its type and the half it falls in, and refuses one with no type", async () => {
    const add = (over: Record<string, unknown>) =>
      video_analysis.addVideoEvent(
        {
          idempotencyKey: idem(),
          id: matchId,
          kind: "set_piece",
          tMs: 100_000,
          xM: 60,
          yM: 0.4,
          ...over,
        },
        as(),
      );
    expect(await code(add({}))).toBe("invalid_argument");
    expect(await code(add({ setPiece: "offside" }))).toBe("invalid_argument");
    expect(await code(add({ kind: "pass", setPiece: "corner" }))).toBe("invalid_argument");
    const corner = await add({ setPiece: "corner", outcome: "retained", trackId: "t3" });
    expect(corner).toMatchObject({
      kind: "set_piece",
      setPiece: "corner",
      outcome: "retained",
      side: "ours",
      period: 2,
      source: "coach_added",
      reviewState: "confirmed",
    });
  });
});

describe("tags and playlists", () => {
  let tagId = "";
  let markA = "";
  let markB = "";
  let playlistId = "";

  it("suggests the sport's tags and lets the coach add a suggestion or their own", async () => {
    const lib = await video_analysis.videoLibrary({ id: matchId }, as());
    expect(lib.presets.map((p) => p.key)).toContain("pressing_trigger");
    expect(lib.editable).toBe(true);
    expect(lib.videoKept).toBe(true);
    const preset = await video_analysis.createVideoTag(
      { idempotencyKey: idem(), id: matchId, presetKey: "pressing_trigger" },
      as(),
    );
    expect(preset).toMatchObject({ presetKey: "pressing_trigger", name: null, colour: "accent" });
    const own = await video_analysis.createVideoTag(
      { idempotencyKey: idem(), id: matchId, name: "  Overload left  ", colour: "warning" },
      as(),
    );
    expect(own).toMatchObject({ presetKey: null, name: "Overload left", colour: "warning" });
    tagId = own.id;
    // The same label again is the tag that is already there.
    expect(
      (
        await video_analysis.createVideoTag(
          { idempotencyKey: idem(), id: matchId, name: "overload LEFT" },
          as(),
        )
      ).id,
    ).toBe(own.id);
    expect(
      (
        await video_analysis.createVideoTag(
          { idempotencyKey: idem(), id: matchId, presetKey: "pressing_trigger" },
          as(),
        )
      ).id,
    ).toBe(preset.id);
  });

  it("refuses a tag that is not a name or a suggestion, or too long, or a colour outside the theme", async () => {
    const make = (over: Record<string, unknown>) =>
      video_analysis.createVideoTag({ idempotencyKey: idem(), id: matchId, ...over }, as());
    expect(await code(make({}))).toBe("invalid_argument");
    expect(await code(make({ name: "a", presetKey: "good_play" }))).toBe("invalid_argument");
    expect(await code(make({ presetKey: "not_a_preset" }))).toBe("invalid_argument");
    expect(await code(make({ name: "x".repeat(41) }))).toBe("invalid_argument");
    expect(await code(make({ name: "ok", colour: "#ff0000" }))).toBe("invalid_argument");
  });

  it("tags moments: a clip window, optionally on an event and on one of our tracks", async () => {
    const mark = (over: Record<string, unknown>) =>
      video_analysis.addVideoTagMark(
        { idempotencyKey: idem(), id: matchId, tagId, tMs: 30_000, ...over },
        as(),
      );
    expect(await code(mark({ durationMs: 500 }))).toBe("invalid_argument");
    expect(await code(mark({ tMs: 601_000 }))).toBe("invalid_argument");
    expect(await code(mark({ note: "x".repeat(201) }))).toBe("invalid_argument");
    expect(await code(mark({ trackId: "t8" }))).toBe("failed_precondition");
    expect(await code(mark({ tagId: "vtg_00000000000000000000000000" }))).toBe("not_found");
    const pass = must(await eventAt(20_300, "pass"), "the pass");
    const a = await mark({ trackId: "t1", eventId: pass.id, note: "Good angle" });
    expect(a).toMatchObject({
      tMs: 30_000,
      durationMs: 10_000,
      trackId: "t1",
      eventId: pass.id,
      note: "Good angle",
    });
    const b = await mark({ tMs: 10_000, durationMs: 20_000, trackId: "t2" });
    markA = a.id;
    markB = b.id;
    const lib = await video_analysis.videoLibrary({ id: matchId }, as());
    expect(lib.marks.map((m) => m.id)).toEqual([markB, markA]);
    expect(JSON.stringify(lib)).not.toMatch(/athlete/i);
  });

  it("builds a playlist from a tag or a list of moments, reorders it and deletes it", async () => {
    const fromTag = await video_analysis.createVideoPlaylist(
      { idempotencyKey: idem(), id: matchId, title: "Overload left", tagId },
      as(),
    );
    expect(fromTag.items.map((i) => i.markId)).toEqual([markB, markA]);
    expect(
      await code(
        video_analysis.createVideoPlaylist(
          { idempotencyKey: idem(), id: matchId, title: "both", tagId, markIds: [markA] },
          as(),
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        video_analysis.createVideoPlaylist(
          { idempotencyKey: idem(), id: matchId, title: "" },
          as(),
        ),
      ),
    ).toBe("invalid_argument");
    playlistId = fromTag.id;
    const reordered = await video_analysis.updateVideoPlaylist(
      {
        idempotencyKey: idem(),
        id: matchId,
        playlistId,
        title: "Second half first",
        items: [{ markId: markA, note: "start here" }, { markId: markB }],
      },
      as(),
    );
    expect(reordered.items).toEqual([
      { markId: markA, note: "start here" },
      { markId: markB, note: null },
    ]);
    expect(reordered.title).toBe("Second half first");
    expect(
      await code(
        video_analysis.updateVideoPlaylist(
          {
            idempotencyKey: idem(),
            id: matchId,
            playlistId,
            items: [{ markId: "vtx_00000000000000000000000000" }],
          },
          as(),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        video_analysis.updateVideoPlaylist(
          { idempotencyKey: idem(), id: matchId, playlistId },
          as(),
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("taking a tag off a moment takes it out of its playlists", async () => {
    await video_analysis.removeVideoTagMark(
      { idempotencyKey: idem(), id: matchId, markId: markB },
      as(),
    );
    const lib = await video_analysis.videoLibrary({ id: matchId }, as());
    expect(lib.marks.map((m) => m.id)).toEqual([markA]);
    expect(
      must(
        lib.playlists.find((p) => p.id === playlistId),
        "playlist",
      ).items.map((i) => i.markId),
    ).toEqual([markA]);
    expect(
      await code(
        video_analysis.removeVideoTagMark(
          { idempotencyKey: idem(), id: matchId, markId: markB },
          as(),
        ),
      ),
    ).toBe("not_found");
  });

  it("is the coach's alone: not a family, not another team's coach, not another academy", async () => {
    for (const who of [w.otherCoach, w.guardian, w.g3, w2.coach])
      expect(await code(video_analysis.videoLibrary({ id: matchId }, { authData: who }))).toBe(
        "not_found",
      );
    const other = await withTenant(await getOrm(), { tenantID: w2.tenantId }, async (em) => ({
      tags: await em.count(VideoTagRow, {}),
      marks: await em.count(VideoTagMarkRow, {}),
      playlists: await em.count(VideoPlaylistRow, {}),
      periods: await em.count(VideoMatchPeriodRow, {}),
      numbers: await em.count(VideoPeriodMetricRow, {}),
    }));
    expect(other).toEqual({ tags: 0, marks: 0, playlists: 0, periods: 0, numbers: 0 });
    expect(await code(video_analysis.videoMatchData({ id: matchId }, { authData: w2.coach }))).toBe(
      "not_found",
    );
  });
});

describe("review, approval and a withdrawal forget what is no longer anyone's to measure or name", () => {
  const forgotten = async () =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
      numberTracks: [
        ...new Set((await em.find(VideoPeriodMetricRow, { matchId })).map((r) => r.trackId)),
      ].sort(),
      receivers: (await em.find(VideoEventRow, { matchId, receiverTrackId: { $ne: null } }))
        .map((e) => [e.tMs, e.receiverTrackId])
        .sort(),
      markTracks: (await em.find(VideoTagMarkRow, { matchId })).map((k) => k.trackId),
    }));

  beforeAll(async () => {
    // Back to the first marks, so the passes and numbers are those of the result, then P3's track linked.
    await ingest();
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    const t = must(
      ids.identities.find((x) => x.suggestedAthleteId === w.p[3]),
      "P3's track",
    );
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: t.trackId, athleteId: must(w.p[3], "P3") },
      as(),
    );
    // A tagged moment on P0's anonymous track and one on P3's (the track ids are new after a re-run).
    const tag = await video_analysis.createVideoTag(
      { idempotencyKey: idem(), id: matchId, presetKey: "good_play" },
      as(),
    );
    for (const trackId of ["t1", "t2"])
      await video_analysis.addVideoTagMark(
        { idempotencyKey: idem(), id: matchId, tagId: tag.id, tMs: 40_000, trackId },
        as(),
      );
  });

  it("before approval P0's anonymous track is measured (the coach sees it), and its tagged moment is there", async () => {
    const before = await forgotten();
    expect(before.numberTracks).toEqual(["t1", "t2", "t4"]);
    expect(before.receivers.map((r) => r[1])).toEqual(expect.arrayContaining(["t1", "t2", "t4"]));
  });

  it("approval excludes every track nobody consented for: no number, no receiver, no tagged track", async () => {
    await asRealEngineResult(w.tenantId, matchId);
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    const after = await forgotten();
    // Only P3's linked track (t2) keeps its numbers; a pass to t1 (P0, no consent) lost its receiver.
    expect(after.numberTracks).toEqual(["t2"]);
    expect(after.receivers.map((r) => r[1])).not.toContain("t1");
    expect(after.receivers.map((r) => r[1])).not.toContain("t4");
    expect(after.markTracks.filter((t) => t === "t1")).toEqual([]);
    expect(after.markTracks).toContain("t2");
    // The passes themselves stay: the ball went somewhere.
    expect(must(await eventAt(22_300, "pass"), "the pass to P0").receiverTrackId).toBeNull();
    // Review is over: the periods can't be marked any more.
    expect(
      await code(
        video_analysis.setMatchPeriods(
          { idempotencyKey: idem(), id: matchId, periods: [{ startMs: 0, endMs: 1000 }] },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
    // The match is still readable by the coach, with no number for anyone excluded.
    const d = await video_analysis.videoMatchData({ id: matchId }, as());
    expect(d.periodsEditable).toBe(false);
    expect(d.playerMetrics.every((m) => m.trackId === "t2")).toBe(true);
  });

  it("a consent withdrawal forgets the child's numbers, the receiver that named them and their tagged moment", async () => {
    expect((await forgotten()).numberTracks).toEqual(["t2"]);
    await onConsentChanged({
      version: 1,
      dedupeKey: "test-consent-match-data",
      tenantId: w.tenantId,
      athleteId: must(w.p[3], "P3"),
      kind: "video_analysis",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    const after = await forgotten();
    expect(after.numberTracks).toEqual([]);
    expect(after.receivers.map((r) => r[1])).not.toContain("t2");
    expect(after.markTracks.every((t) => t === null)).toBe(true);
    const d = await video_analysis.videoMatchData({ id: matchId }, as());
    expect(d.playerMetrics).toEqual([]);
    expect(d.passEdges.filter((e) => e.fromTrackId === "t2" || e.toTrackId === "t2")).toEqual([]);
  });

  it("tags can still be added after approval (the analysis is shared), and the match's deletion takes them all", async () => {
    const lib = await video_analysis.videoLibrary({ id: matchId }, as());
    expect(lib.editable).toBe(true);
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
    const left = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
      match: await em.count(VideoMatchRow, { id: matchId }),
      periods: await em.count(VideoMatchPeriodRow, { matchId }),
      numbers: await em.count(VideoPeriodMetricRow, { matchId }),
      marks: await em.count(VideoTagMarkRow, { matchId }),
      playlists: await em.count(VideoPlaylistRow, { matchId }),
    }));
    expect(left).toEqual({ match: 0, periods: 0, numbers: 0, marks: 0, playlists: 0 });
  });
});
