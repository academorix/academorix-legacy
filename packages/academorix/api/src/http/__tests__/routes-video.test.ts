import { describe, expect, it, vi } from "vitest";

import { video_analysis } from "../../generated/encore-client";
import type { RouteContext } from "../routes";
import { VIDEO_ROUTES } from "../routes-video";

/*
 * Video analysis routes (phase 5a, ADR 0041): each client method reaches its video-analysis
 * endpoint with the path ids and the idempotency key, and never sends a tenant or scope.
 */

const match = { id: "vma_1", fixtureId: "fix_1", status: "draft" };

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
