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
    videoPassMap: vi.fn(async () => ({ passes: [] })),
    videoMatchNote: vi.fn(async () => ({ matchId: "vma_1", note: null })),
    setVideoMatchNote: vi.fn(async () => ({ matchId: "vma_1", note: null })),
    removeVideoMatchNote: vi.fn(async () => ({ ok: true })),
    playVideoMatchNote: vi.fn(async () => ({ url: "https://example.test/n", durationS: 42 })),
  };
  return { v: fake, c: { enc: { video_analysis: fake } } as unknown as RouteContext };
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
