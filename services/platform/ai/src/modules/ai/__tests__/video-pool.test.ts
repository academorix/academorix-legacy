import { describe, expect, it } from "vitest";

import {
  compareFootage,
  FOOTAGE_CLOSE_PERCENT,
  footageReading,
  videoAlertLimit,
  videoGate,
  videoPauseMessage,
} from "../functions/video-pool.function";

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

describe("footageReading (V21: footage hours per academy, in videos)", () => {
  const n = { used: 1, planUsed: 1, allowance: 4, packsLeft: 0 };

  it("counts what is left from the plan and the packs, and the share used", () => {
    expect(footageReading(n)).toEqual({ left: 3, total: 4, percent: 25, standing: "ok" });
    expect(footageReading({ ...n, packsLeft: 5 })).toEqual({
      left: 8,
      total: 9,
      percent: 11,
      standing: "ok",
    });
  });

  it("is close from 80% and used up when nothing is left to start a video with", () => {
    expect(FOOTAGE_CLOSE_PERCENT).toBe(80);
    expect(footageReading({ ...n, used: 3, planUsed: 3 }).standing).toBe("ok");
    expect(footageReading({ ...n, used: 4, planUsed: 4, allowance: 5 })).toMatchObject({
      percent: 80,
      standing: "close",
    });
    expect(footageReading({ ...n, used: 4, planUsed: 4 })).toEqual({
      left: 0,
      total: 4,
      percent: 100,
      standing: "used_up",
    });
  });

  it("pack videos used this month count, and the plan never goes below zero", () => {
    // 2 plan videos and 3 pack videos used, 1 pack video left: 5 of 6.
    expect(footageReading({ used: 5, planUsed: 2, allowance: 2, packsLeft: 1 })).toEqual({
      left: 1,
      total: 6,
      percent: 83,
      standing: "close",
    });
    // The allowance went down mid-month: the plan has nothing left, never a negative.
    expect(footageReading({ used: 3, planUsed: 3, allowance: 1, packsLeft: 0 })).toMatchObject({
      left: 0,
      standing: "used_up",
    });
  });

  it("no plan limit is never close", () => {
    expect(footageReading({ ...n, allowance: null })).toEqual({
      left: null,
      total: null,
      percent: null,
      standing: "ok",
    });
  });

  it("orders used up, then close, then the rest; the fullest first", () => {
    const rows = [
      { id: "a", standing: "ok" as const, percent: 50, used: 1 },
      { id: "b", standing: "close" as const, percent: 80, used: 4 },
      { id: "c", standing: "used_up" as const, percent: 100, used: 2 },
      { id: "d", standing: "close" as const, percent: 90, used: 9 },
      { id: "e", standing: "ok" as const, percent: null, used: 3 },
    ];
    expect(rows.sort(compareFootage).map((r) => r.id)).toEqual(["c", "d", "b", "a", "e"]);
  });
});
