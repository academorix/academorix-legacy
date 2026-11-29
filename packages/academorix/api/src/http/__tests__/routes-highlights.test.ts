import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { HIGHLIGHT_ROUTES } from "../routes-highlights";

/*
 * Player highlight reel routes (video.highlights): each client method reaches its video-analysis
 * endpoint with the path id, the idempotency key and (approval) the single-use token, and never
 * sends a tenant, a scope or an athlete id.
 */

const reel = { id: "vhr_1", status: "pending_approval" };

function ctx() {
  const video_analysis = {
    cutMatchHighlights: vi.fn(async () => ({ created: 1 })),
    highlightQueue: vi.fn(async () => ({ reels: [reel] })),
    highlightReview: vi.fn(async () => ({ reel, approvalToken: "tok" })),
    approveHighlight: vi.fn(async () => reel),
    rejectHighlight: vi.fn(async () => reel),
    playHighlight: vi.fn(async () => ({ url: "https://signed", expiresAt: "x" })),
    fixtureHighlightReels: vi.fn(async () => ({ fixtureId: "fxt_1", reels: [reel] })),
  };
  return { v: video_analysis, c: { enc: { video_analysis } } as unknown as RouteContext };
}

describe("highlight routes", () => {
  it("map each method to its endpoint with the path id, key and token only", async () => {
    const { v, c } = ctx();
    await HIGHLIGHT_ROUTES.cutMatchHighlights!.impl(c)({ idempotencyKey: "k1", id: "vmt_1" });
    expect(v.cutMatchHighlights).toHaveBeenCalledWith("vmt_1", { idempotencyKey: "k1" });

    expect(await HIGHLIGHT_ROUTES.highlightQueue!.impl(c)()).toEqual([reel]);
    await HIGHLIGHT_ROUTES.highlightReview!.impl(c)("vhr_1");
    expect(v.highlightReview).toHaveBeenCalledWith("vhr_1");

    await HIGHLIGHT_ROUTES.approveHighlight!.impl(c)({
      idempotencyKey: "k2",
      id: "vhr_1",
      approvalToken: "tok",
    });
    expect(v.approveHighlight).toHaveBeenCalledWith("vhr_1", {
      idempotencyKey: "k2",
      approvalToken: "tok",
    });

    await HIGHLIGHT_ROUTES.rejectHighlight!.impl(c)({ idempotencyKey: "k3", id: "vhr_1" });
    expect(v.rejectHighlight).toHaveBeenCalledWith("vhr_1", { idempotencyKey: "k3" });

    expect((await HIGHLIGHT_ROUTES.playHighlight!.impl(c)("vhr_1")).url).toBe("https://signed");
    expect(await HIGHLIGHT_ROUTES.fixtureHighlights!.impl(c)("fxt_1")).toEqual([reel]);
    expect(v.fixtureHighlightReels).toHaveBeenCalledWith("fxt_1");
  });

  it("every route is a video-analysis endpoint", () => {
    for (const r of Object.values(HIGHLIGHT_ROUTES)) expect(r!.service).toBe("video-analysis");
  });
});
