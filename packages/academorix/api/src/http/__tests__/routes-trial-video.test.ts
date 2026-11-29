import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { TRIAL_VIDEO_ROUTES } from "../routes-trial-video";
import { TRIALS_ROUTES } from "../routes-trials";

/*
 * Trial-day assessment routes (video.trialDay): each client method reaches its video-analysis (or,
 * for the consent, people) endpoint with the path ids, the idempotency key and its fields only —
 * never a tenant, a scope or a name.
 */

const slot = { slotId: "tsl_1", trialists: [] };

function ctx() {
  const video_analysis = {
    trialVideoSlot: vi.fn(async () => slot),
    createTrialVideo: vi.fn(async () => ({ id: "vts_1" })),
    requestTrialVideoUpload: vi.fn(async () => ({ fileId: "file_1", parts: [] })),
    trialVideoUploaded: vi.fn(async () => ({ id: "vts_1", status: "review" })),
    setTrialTrack: vi.fn(async () => slot),
    assessTrialVideo: vi.fn(async () => ({ created: 1 })),
    deleteTrialVideo: vi.fn(async () => ({ ok: true })),
    trialistVideo: vi.fn(async () => ({ slotId: "tsl_1" })),
    playTrialClipLink: vi.fn(async () => ({ url: "https://signed", expiresAt: "x" })),
    trialVideoSettings: vi.fn(async () => ({ retentionDays: 30 })),
    saveTrialVideoSettings: vi.fn(async () => ({ retentionDays: 7 })),
  };
  const people = { recordTrialVideoConsent: vi.fn(async () => ({ id: "tcd_1" })) };
  return {
    v: video_analysis,
    p: people,
    c: { enc: { video_analysis, people } } as unknown as RouteContext,
  };
}

describe("trial video routes", () => {
  it("map each method to its endpoint with path ids, key and fields only", async () => {
    const { v, p, c } = ctx();
    const R = TRIAL_VIDEO_ROUTES;
    expect(await R.trialVideoSlot!.impl(c)("tsl_1")).toEqual(slot);
    expect(v.trialVideoSlot).toHaveBeenCalledWith("tsl_1");
    await R.createTrialVideo!.impl(c)({ idempotencyKey: "k1", slotId: "tsl_1" });
    expect(v.createTrialVideo).toHaveBeenCalledWith("tsl_1", { idempotencyKey: "k1" });
    await R.requestTrialVideoUpload!.impl(c)({
      idempotencyKey: "k2",
      id: "vts_1",
      name: "t.mp4",
      mime: "video/mp4",
      sizeBytes: 10,
    });
    expect(v.requestTrialVideoUpload).toHaveBeenCalledWith("vts_1", {
      idempotencyKey: "k2",
      name: "t.mp4",
      mime: "video/mp4",
      sizeBytes: 10,
    });
    await R.trialVideoUploaded!.impl(c)({ idempotencyKey: "k3", id: "vts_1" });
    expect(v.trialVideoUploaded).toHaveBeenCalledWith("vts_1", { idempotencyKey: "k3" });
    await R.setTrialTrack!.impl(c)({
      idempotencyKey: "k4",
      id: "vts_1",
      trackId: "t2",
      candidateId: "tcd_1",
    });
    expect(v.setTrialTrack).toHaveBeenCalledWith("vts_1", "t2", {
      idempotencyKey: "k4",
      candidateId: "tcd_1",
    });
    await R.assessTrialVideo!.impl(c)({ idempotencyKey: "k5", id: "vts_1" });
    expect(v.assessTrialVideo).toHaveBeenCalledWith("vts_1", { idempotencyKey: "k5" });
    await R.deleteTrialVideo!.impl(c)({ idempotencyKey: "k6", id: "vts_1" });
    expect(v.deleteTrialVideo).toHaveBeenCalledWith("vts_1", { idempotencyKey: "k6" });
    await R.trialistVideo!.impl(c)({ candidateId: "tcd_1" });
    expect(v.trialistVideo).toHaveBeenCalledWith({ candidateId: "tcd_1" });
    await R.trialistVideo!.impl(c)({ registrationId: "reg_1" as never });
    expect(v.trialistVideo).toHaveBeenLastCalledWith({ registrationId: "reg_1" });
    expect((await R.playTrialClip!.impl(c)("vtc_1")).url).toBe("https://signed");
    expect(v.playTrialClipLink).toHaveBeenCalledWith("vtc_1");
    await R.trialVideoSettings!.impl(c)();
    await R.saveTrialVideoSettings!.impl(c)({ idempotencyKey: "k7", retentionDays: 7 });
    expect(v.saveTrialVideoSettings).toHaveBeenCalledWith({
      idempotencyKey: "k7",
      retentionDays: 7,
    });

    await TRIALS_ROUTES.recordTrialVideoConsent!.impl(c)({
      idempotencyKey: "k8",
      candidateId: "tcd_1",
      granted: true,
      givenBy: "guardian",
      textVersion: "trial-video-v1",
    });
    expect(p.recordTrialVideoConsent).toHaveBeenCalledWith("tcd_1", {
      idempotencyKey: "k8",
      granted: true,
      givenBy: "guardian",
      textVersion: "trial-video-v1",
    });
  });

  it("every trial video route is a video-analysis endpoint", () => {
    for (const r of Object.values(TRIAL_VIDEO_ROUTES)) expect(r!.service).toBe("video-analysis");
  });
});
