import { describe, expect, it, vi } from "vitest";

import { video_analysis } from "../generated/encore-client";
import type { RouteContext } from "./routes";
import { VIDEO_ROUTES } from "./routes-video";

/*
 * Video analysis routes (phase 5a, ADR 0041): each client method reaches its video-analysis
 * endpoint with the path ids and the idempotency key, and never sends a tenant or scope.
 */

const match = { id: "vma_1", fixtureId: "fix_1", status: "draft" };

/**
 * Looks up a video route by its client method and fails the test when it is missing, so the
 * new cases need no non-null assertion.
 */
function route<K extends keyof typeof VIDEO_ROUTES>(
  name: K,
): NonNullable<(typeof VIDEO_ROUTES)[K]> {
  const found = VIDEO_ROUTES[name];
  if (!found) throw new Error(`no video route ${String(name)}`);
  return found;
}

function ctx() {
  const fake = {
    createVideoMatch: vi.fn(async () => match),
    videoMatches: vi.fn(async () => ({ matches: [match] })),
    videoMatch: vi.fn(async () => match),
    requestMatchUpload: vi.fn(async () => ({ parts: [] })),
    matchUploaded: vi.fn(async () => match),
    matchIdentities: vi.fn(async () => ({ identities: [] })),
    setTrackIdentity: vi.fn(async () => ({ trackId: "t2" })),
    approveMatch: vi.fn(async () => match),
    deleteVideoMatch: vi.fn(async () => ({ ok: true })),
    videoSummary: vi.fn(async () => ({ players: [] })),
    matchCalibration: vi.fn(async () => ({ calibration: null })),
    setMatchCalibration: vi.fn(async () => ({ calibration: null })),
    matchMoment: vi.fn(async () => ({ placements: [] })),
    openMomentInStudio: vi.fn(async () => ({ boardId: "brd_1" })),
    videoMatchData: vi.fn(async () => ({ periods: [] })),
    videoMatchAnalytics: vi.fn(async () => ({ windows: [] })),
    recomputeVideoMatch: vi.fn(async () => ({ outcome: "sample" })),
    videoTeamAnalytics: vi.fn(async () => ({ team: [] })),
    videoAthleteAnalytics: vi.fn(async () => ({ season: [] })),
    searchVideoMoments: vi.fn(async () => ({ results: [] })),
    setMatchPeriods: vi.fn(async () => ({ periods: [] })),
    videoLibrary: vi.fn(async () => ({ tags: [] })),
    createVideoTag: vi.fn(async () => ({ id: "vtg_1" })),
    addVideoTagMark: vi.fn(async () => ({ id: "vtx_1" })),
    removeVideoTagMark: vi.fn(async () => ({ ok: true })),
    createVideoPlaylist: vi.fn(async () => ({ id: "vpy_1" })),
    updateVideoPlaylist: vi.fn(async () => ({ id: "vpy_1" })),
    deleteVideoPlaylist: vi.fn(async () => ({ ok: true })),
    addVideoEvent: vi.fn(async () => ({ id: "vme_1" })),
    updateVideoEvent: vi.fn(async () => ({ id: "vme_1" })),
    videoPassMap: vi.fn(async () => ({ passes: [] })),
    videoMatchNote: vi.fn(async () => ({ matchId: "vma_1", note: null })),
    setVideoMatchNote: vi.fn(async () => ({ matchId: "vma_1", note: null })),
    removeVideoMatchNote: vi.fn(async () => ({ ok: true })),
    playVideoMatchNote: vi.fn(async () => ({ url: "https://example.test/n", durationS: 42 })),
  };
  return { v: fake, c: { enc: { video_analysis: fake } } as unknown as RouteContext };
}

/** A registered route, or a failure naming the missing one (the routes map is partial). */
function route<K extends keyof typeof VIDEO_ROUTES>(
  name: K,
): NonNullable<(typeof VIDEO_ROUTES)[K]> {
  const found = VIDEO_ROUTES[name];
  if (!found) throw new Error(`missing route ${String(name)}`);
  return found;
}

describe("video routes", () => {
  it("map each method to its endpoint with the path ids and the idempotency key", async () => {
    const { v, c } = ctx();
    await VIDEO_ROUTES.createVideoMatch!.impl(c)({ idempotencyKey: "k1", fixtureId: "fix_1" });
    expect(v.createVideoMatch).toHaveBeenCalledWith({ idempotencyKey: "k1", fixtureId: "fix_1" });

    expect(await VIDEO_ROUTES.videoMatches!.impl(c)("fix_1")).toEqual([match]);
    expect(v.videoMatches).toHaveBeenCalledWith({ fixtureId: "fix_1" });

    await VIDEO_ROUTES.requestMatchUpload!.impl(c)({
      idempotencyKey: "k2",
      id: "vma_1",
      name: "u10.mp4",
      mime: "video/mp4",
      sizeBytes: 2048,
    });
    expect(v.requestMatchUpload).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "k2",
      name: "u10.mp4",
      mime: "video/mp4",
      sizeBytes: 2048,
    });

    await VIDEO_ROUTES.setTrackIdentity!.impl(c)({
      idempotencyKey: "k3",
      id: "vma_1",
      trackId: "t2",
      athleteId: null,
    });
    expect(v.setTrackIdentity).toHaveBeenCalledWith("vma_1", "t2", {
      idempotencyKey: "k3",
      athleteId: null,
    });

    await VIDEO_ROUTES.approveMatch!.impl(c)({ idempotencyKey: "k4", id: "vma_1" });
    expect(v.approveMatch).toHaveBeenCalledWith("vma_1", { idempotencyKey: "k4" });
    await VIDEO_ROUTES.deleteVideoMatch!.impl(c)({ idempotencyKey: "k5", id: "vma_1" });
    expect(v.deleteVideoMatch).toHaveBeenCalledWith("vma_1", { idempotencyKey: "k5" });

    await VIDEO_ROUTES.videoSummary!.impl(c)("fix_1");
    expect(v.videoSummary).toHaveBeenCalledWith("fix_1");

    await VIDEO_ROUTES.matchCalibration!.impl(c)("vma_1");
    expect(v.matchCalibration).toHaveBeenCalledWith("vma_1");
    const points = [{ landmark: "centre_spot", u: 0.5, v: 0.6 }];
    await VIDEO_ROUTES.setMatchCalibration!.impl(c)({ idempotencyKey: "k6", id: "vma_1", points });
    expect(v.setMatchCalibration).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "k6",
      points,
      pitch: null,
    });
  });

  it("Coach Studio moments: the time rounded to a millisecond, the title and the key", async () => {
    const { v, c } = ctx();
    await VIDEO_ROUTES.matchMoment!.impl(c)({ id: "vma_1", tMs: 12_000.4 });
    expect(v.matchMoment).toHaveBeenCalledWith("vma_1", { tMs: 12_000 });
    await VIDEO_ROUTES.openMomentInStudio!.impl(c)({
      idempotencyKey: "k7",
      id: "vma_1",
      tMs: 754_000,
      title: "Match moment 12:34",
    });
    expect(v.openMomentInStudio).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "k7",
      tMs: 754_000,
      title: "Match moment 12:34",
    });
  });

  it("match data: periods, tags and playlists reach their endpoints with the path ids and the key", async () => {
    const { v, c } = ctx();
    await route("videoMatchData").impl(c)("vma_1");
    expect(v.videoMatchData).toHaveBeenCalledWith("vma_1");
    await route("videoLibrary").impl(c)("vma_1");
    expect(v.videoLibrary).toHaveBeenCalledWith("vma_1");
    await route("setMatchPeriods").impl(c)({
      idempotencyKey: "m1",
      id: "vma_1",
      periods: [{ startMs: 0, endMs: 2_700_000 }],
    });
    expect(v.setMatchPeriods).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "m1",
      periods: [{ startMs: 0, endMs: 2_700_000 }],
    });
    await route("createVideoTag").impl(c)({
      idempotencyKey: "m2",
      id: "vma_1",
      presetKey: "good_play",
    });
    expect(v.createVideoTag).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "m2",
      presetKey: "good_play",
      name: undefined,
      colour: undefined,
    });
    await route("addVideoTagMark").impl(c)({
      idempotencyKey: "m3",
      id: "vma_1",
      tagId: "vtg_1",
      tMs: 5000,
      trackId: "t2",
    });
    expect(v.addVideoTagMark).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "m3",
      tagId: "vtg_1",
      tMs: 5000,
      durationMs: undefined,
      eventId: undefined,
      trackId: "t2",
      note: undefined,
    });
    await route("removeVideoTagMark").impl(c)({
      idempotencyKey: "m4",
      id: "vma_1",
      markId: "vtx_1",
    });
    expect(v.removeVideoTagMark).toHaveBeenCalledWith("vma_1", "vtx_1", { idempotencyKey: "m4" });
    await route("createVideoPlaylist").impl(c)({
      idempotencyKey: "m5",
      id: "vma_1",
      title: "Corners",
      markIds: ["vtx_1", "vtx_2"],
    });
    expect(v.createVideoPlaylist).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "m5",
      title: "Corners",
      note: undefined,
      markIds: ["vtx_1", "vtx_2"],
      tagId: undefined,
    });
    await route("updateVideoPlaylist").impl(c)({
      idempotencyKey: "m6",
      id: "vma_1",
      playlistId: "vpy_1",
      items: [{ markId: "vtx_2", note: "first" }],
    });
    expect(v.updateVideoPlaylist).toHaveBeenCalledWith("vma_1", "vpy_1", {
      idempotencyKey: "m6",
      title: undefined,
      note: undefined,
      items: [{ markId: "vtx_2", note: "first" }],
    });
    await route("deleteVideoPlaylist").impl(c)({
      idempotencyKey: "m7",
      id: "vma_1",
      playlistId: "vpy_1",
    });
    expect(v.deleteVideoPlaylist).toHaveBeenCalledWith("vma_1", "vpy_1", { idempotencyKey: "m7" });
  });

  it("an event's match data (set piece, outcome, receiver) goes with the add and the correction", async () => {
    const { v, c } = ctx();
    await route("addVideoEvent").impl(c)({
      idempotencyKey: "e1",
      id: "vma_1",
      kind: "set_piece",
      tMs: 1000,
      setPiece: "corner",
      outcome: "retained",
    });
    expect(v.addVideoEvent).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "e1",
      kind: "set_piece",
      tMs: 1000,
      trackId: undefined,
      xM: undefined,
      yM: undefined,
      setPiece: "corner",
      outcome: "retained",
      receiverTrackId: undefined,
    });
    await route("updateVideoEvent").impl(c)({
      idempotencyKey: "e2",
      id: "vma_1",
      eventId: "vme_1",
      receiverTrackId: "t3",
    });
    expect(v.updateVideoEvent).toHaveBeenCalledWith("vma_1", "vme_1", {
      idempotencyKey: "e2",
      kind: undefined,
      tMs: undefined,
      trackId: undefined,
      xM: undefined,
      yM: undefined,
      setPiece: undefined,
      outcome: undefined,
      receiverTrackId: "t3",
    });
  });

  it("the data platform: analytics, recompute, seasons and search reach their endpoints, no tenant sent", async () => {
    const { v, c } = ctx();
    await route("videoMatchAnalytics").impl(c)("vma_1");
    expect(v.videoMatchAnalytics).toHaveBeenCalledWith("vma_1");
    await route("recomputeVideoMatch").impl(c)({ idempotencyKey: "r1", id: "vma_1" });
    expect(v.recomputeVideoMatch).toHaveBeenCalledWith("vma_1", { idempotencyKey: "r1" });
    await route("videoTeamAnalytics").impl(c)({ teamId: "tea_1" });
    expect(v.videoTeamAnalytics).toHaveBeenCalledWith("tea_1", {});
    await route("videoTeamAnalytics").impl(c)({ teamId: "tea_1", season: "2026/27" });
    expect(v.videoTeamAnalytics).toHaveBeenLastCalledWith("tea_1", { season: "2026/27" });
    await route("videoAthleteAnalytics").impl(c)({
      athleteId: "ath_1",
      teamId: "tea_1",
      matchId: "vma_1",
    });
    expect(v.videoAthleteAnalytics).toHaveBeenCalledWith("ath_1", {
      teamId: "tea_1",
      matchId: "vma_1",
    });
    await route("searchVideoMoments").impl(c)({ teamId: "tea_1", q: "overlap", limit: 5 });
    expect(v.searchVideoMoments).toHaveBeenCalledWith({ teamId: "tea_1", q: "overlap", limit: 5 });
    const sent = JSON.stringify(v.searchVideoMoments.mock.calls);
    expect(sent).not.toMatch(/tenant|scope/i);
  });

  it("pass map and spoken note: the match id in the path, a whole-millisecond range, the key and the file", async () => {
    const { v, c } = ctx();
    await route("videoPassMap").impl(c)({ id: "vma_1" });
    expect(v.videoPassMap).toHaveBeenLastCalledWith("vma_1", {});
    await route("videoPassMap").impl(c)({ id: "vma_1", fromMs: 1000.4, toMs: 300_000.6 });
    expect(v.videoPassMap).toHaveBeenLastCalledWith("vma_1", { fromMs: 1000, toMs: 300_001 });
    await route("videoPassMap").impl(c)({ id: "vma_1", fromMs: 0 });
    expect(v.videoPassMap).toHaveBeenLastCalledWith("vma_1", { fromMs: 0 });

    await route("videoMatchNote").impl(c)("vma_1");
    expect(v.videoMatchNote).toHaveBeenCalledWith("vma_1");
    await route("setVideoMatchNote").impl(c)({
      idempotencyKey: "k8",
      id: "vma_1",
      fileId: "fil_1",
    });
    expect(v.setVideoMatchNote).toHaveBeenCalledWith("vma_1", {
      idempotencyKey: "k8",
      fileId: "fil_1",
    });
    await route("removeVideoMatchNote").impl(c)({ idempotencyKey: "k9", id: "vma_1" });
    expect(v.removeVideoMatchNote).toHaveBeenCalledWith("vma_1", { idempotencyKey: "k9" });
    await route("playVideoMatchNote").impl(c)("vma_1");
    expect(v.playVideoMatchNote).toHaveBeenCalledWith("vma_1");
    // A tenant or scope is never a parameter.
    for (const call of [
      v.videoPassMap.mock.calls,
      v.setVideoMatchNote.mock.calls,
      v.removeVideoMatchNote.mock.calls,
    ])
      expect(JSON.stringify(call)).not.toMatch(/tenant|scope/i);
  });

  it("the spoken note and pass map endpoints exist on the generated client", () => {
    const client = video_analysis.ServiceClient.prototype;
    expect(typeof client.videoPassMap).toBe("function");
    expect(typeof client.videoMatchNote).toBe("function");
    expect(typeof client.setVideoMatchNote).toBe("function");
    expect(typeof client.removeVideoMatchNote).toBe("function");
    expect(typeof client.playVideoMatchNote).toBe("function");
  });

  it("the generated client has every endpoint the routes call", () => {
    const proto = video_analysis.ServiceClient.prototype as unknown as Record<string, unknown>;
    for (const m of [
      "matchCalibration",
      "setMatchCalibration",
      "matchIdentities",
      "videoSummary",
      "matchMoment",
      "openMomentInStudio",
      "videoMatchData",
      "setMatchPeriods",
      "videoLibrary",
      "createVideoTag",
      "addVideoTagMark",
      "removeVideoTagMark",
      "createVideoPlaylist",
      "updateVideoPlaylist",
      "deleteVideoPlaylist",
      "videoMatchAnalytics",
      "recomputeVideoMatch",
      "videoTeamAnalytics",
      "videoAthleteAnalytics",
      "searchVideoMoments",
    ])
      expect(typeof proto[m], m).toBe("function");
  });

  it("every route belongs to video-analysis (the operator view is served by support)", () => {
    for (const [name, r] of Object.entries(VIDEO_ROUTES))
      expect(r?.service).toBe(name === "videoOperatorRuns" ? "support" : "video-analysis");
  });

  it("the timeline and operator endpoints exist on the generated client", () => {
    const video = video_analysis.ServiceClient.prototype as unknown as Record<string, unknown>;
    for (const m of ["videoEvents", "addVideoEvent", "updateVideoEvent", "removeVideoEvent"])
      expect(typeof video[m], m).toBe("function");
    expect(VIDEO_ROUTES.videoOperatorRuns?.endpoint).toBe("GET /support/operator/video/runs");
    expect(VIDEO_ROUTES.retryMatchAnalysis?.endpoint).toBe("POST /video/matches/:id/retry");
  });
});
