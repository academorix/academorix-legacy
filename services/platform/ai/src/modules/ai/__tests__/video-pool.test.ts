import { describe, expect, it } from "vitest";

import { videoAlertLimit, videoGate, videoPauseMessage } from "../functions/video-pool.function";

/*
 * The Video Analytics pool's arithmetic (owner decision 2026-11-12): academy cap → plan
 * allowance → purchased packs; a job is all or nothing; the alert limit; the refusal lines.
 */

const base = { videos: 1, used: 0, planUsed: 0, academyCap: null, allowance: 2, packsLeft: 0 };

describe("videoGate", () => {
  it("pays from the plan while it has room", () => {
    expect(videoGate(base)).toEqual({ stop: null, planVideos: 1, topUpVideos: 0 });
    expect(videoGate({ ...base, used: 1, planUsed: 1 })).toEqual({
      stop: null,
      planVideos: 1,
      topUpVideos: 0,
    });
  });

  it("at the allowance, packs pay; with no pack left the job is refused", () => {
    expect(videoGate({ ...base, used: 2, planUsed: 2 })).toEqual({
      stop: "allowance",
      planVideos: 0,
      topUpVideos: 0,
    });
    expect(videoGate({ ...base, used: 2, planUsed: 2, packsLeft: 3 })).toEqual({
      stop: null,
      planVideos: 0,
      topUpVideos: 1,
    });
  });

  it("a long video splits between the plan and the packs, or is refused whole", () => {
    expect(videoGate({ ...base, videos: 3, used: 1, planUsed: 1, packsLeft: 2 })).toEqual({
      stop: null,
      planVideos: 1,
      topUpVideos: 2,
    });
    expect(videoGate({ ...base, videos: 3, used: 1, planUsed: 1, packsLeft: 1 }).stop).toBe(
      "allowance",
    );
  });

  it("the academy's own cap stops first, and packs never lift it", () => {
    expect(videoGate({ ...base, academyCap: 1, used: 1, planUsed: 1, packsLeft: 9 }).stop).toBe(
      "academy_cap",
    );
    expect(videoGate({ ...base, videos: 2, academyCap: 2, used: 1, packsLeft: 9 }).stop).toBe(
      "academy_cap",
    );
    // 0 = no cap.
    expect(videoGate({ ...base, academyCap: 0 }).stop).toBeNull();
  });

  it("a top-up-paid video counts toward the cap but not toward the plan's part", () => {
    // 2 plan videos + 1 pack video used: the plan is full, the cap of 4 has room for 1.
    expect(videoGate({ ...base, academyCap: 4, used: 3, planUsed: 2, packsLeft: 1 })).toEqual({
      stop: null,
      planVideos: 0,
      topUpVideos: 1,
    });
  });

  it("no plan limit pays from the plan", () => {
    expect(videoGate({ ...base, allowance: null, used: 99 })).toEqual({
      stop: null,
      planVideos: 1,
      topUpVideos: 0,
    });
  });
});

describe("videoAlertLimit", () => {
  it("is the smaller of the academy cap and the allowance", () => {
    expect(videoAlertLimit(null, 6)).toBe(6);
    expect(videoAlertLimit(0, 6)).toBe(6);
    expect(videoAlertLimit(4, 6)).toBe(4);
    expect(videoAlertLimit(9, 6)).toBe(6);
    expect(videoAlertLimit(3, null)).toBe(3);
    expect(videoAlertLimit(null, null)).toBeNull();
  });
});

describe("videoPauseMessage", () => {
  it("says who can add videos and when they reset", () => {
    expect(videoPauseMessage("allowance", "1 December 2026")).toBe(
      "This academy's Video Analytics videos for this month are used up. They reset on 1 December 2026; an owner can add videos in Settings → AI.",
    );
    expect(videoPauseMessage("academy_cap", "1 December 2026")).toContain(
      "reached its own Video Analytics limit",
    );
  });
});
