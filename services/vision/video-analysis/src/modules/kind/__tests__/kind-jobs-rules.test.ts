// Academorix file contract:
// Purpose: pins the kinds of remote video work (which flag each follows, which outputs each may write) and the footage-minute metering rule per job.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  allowedOutputNames,
  BLUR_KIND,
  ceilMinuteMin10,
  clipFileIds,
  FLAG_KIND,
  FOOTAGE_METERED_KINDS,
  footageMinutesFor,
  footageSecondsOf,
  isClipKind,
  type FlaggedVideoJobKind,
  isVideoJobKind,
  type VideoJobKind,
  outputNamesRefusal,
  TRACKING_KIND,
  VIDEO_JOB_KINDS,
} from "../functions/kind-jobs-rules.function";
import { RUNNER_FLAGS } from "../../match_analysis/functions/runner-choice.function";

const cut = {
  cut: {
    reels: [
      {
        reelId: "hlr_0123456789abcdef",
        clips: [{ clipId: "hlc_aaaaaaaaaaaa" }, { clipId: "hlc_bbbbbbbbbbbb" }],
      },
      { reelId: "hlr_fedcba9876543210", clips: [{ clipId: "hlc_cccccccccccc" }] },
    ],
  },
};

describe("kinds of remote video work (ADR 0073 decision 13)", () => {
  it("every kind follows its own runner flag; a trial day's analysis and clips share one", () => {
    expect(FLAG_KIND).toEqual({
      match: "match",
      highlights: "highlights",
      skills: "skills",
      trial_analysis: "trialDay",
      trial_clips: "trialDay",
    });
    const flagged = VIDEO_JOB_KINDS.filter(
      (k): k is FlaggedVideoJobKind => k !== BLUR_KIND && k !== TRACKING_KIND,
    );
    for (const k of flagged) expect(RUNNER_FLAGS[FLAG_KIND[k]]).toMatch(/^video\./);
  });

  it("the Doha blur pass and tracking work follow no flag: each runs on the CPU job only", () => {
    expect(VIDEO_JOB_KINDS).toContain("blur");
    expect(VIDEO_JOB_KINDS).toContain("tracking");
    expect(Object.keys(FLAG_KIND)).not.toContain("blur");
    expect(Object.keys(FLAG_KIND)).not.toContain("tracking");
    expect(Object.keys(FLAG_KIND).sort()).toEqual(
      VIDEO_JOB_KINDS.filter((k) => k !== "blur" && k !== "tracking").sort(),
    );
  });

  it("tracking work (ADR 0080) is metered nothing and writes a file only for a rewrite", () => {
    expect(footageMinutesFor("tracking", "cloudrun", 5400)).toBe(0);
    expect([...allowedOutputNames("tracking", { op: "recompute" })]).toEqual(["result.json"]);
    expect([...allowedOutputNames("tracking", { op: "rewrite" })].sort()).toEqual([
      "result.json",
      "tracking.parquet",
    ]);
    expect(outputNamesRefusal("match", {}, ["result.json", "tracking.parquet"])).not.toBeNull();
    expect(outputNamesRefusal("match", { trackingStore: true }, ["tracking.parquet"])).toBeNull();
  });

  it("knows its kinds and nothing else", () => {
    expect(VIDEO_JOB_KINDS.every(isVideoJobKind)).toBe(true);
    expect(isVideoJobKind("export")).toBe(false);
    expect(isVideoJobKind(null)).toBe(false);
  });

  it("only a highlight cut and a trial day's clips cut clips", () => {
    expect(VIDEO_JOB_KINDS.filter(isClipKind)).toEqual(["highlights", "trial_clips"]);
  });
});

describe("what a job may write", () => {
  it("a match, a skills clip and a trial analysis write the result only", () => {
    for (const k of ["match", "skills", "trial_analysis"] as const) {
      expect([...allowedOutputNames(k, cut)]).toEqual(["result.json"]);
      expect(outputNamesRefusal(k, cut, ["result.json"])).toBeNull();
      expect(outputNamesRefusal(k, cut, ["result.json", "hlc_aaaaaaaaaaaa.mp4"])).toMatch(
        /may not write/,
      );
    }
  });

  it("a clip job writes a file for each clip and reel its own stored spec names, and nothing else", () => {
    for (const k of ["highlights", "trial_clips"] as const) {
      expect(clipFileIds(k, cut)).toEqual([
        "hlr_0123456789abcdef",
        "hlc_aaaaaaaaaaaa",
        "hlc_bbbbbbbbbbbb",
        "hlr_fedcba9876543210",
        "hlc_cccccccccccc",
      ]);
      expect(
        outputNamesRefusal(k, cut, [
          "result.json",
          "hlc_aaaaaaaaaaaa.mp4",
          "hlr_0123456789abcdef.mp4",
        ]),
      ).toBeNull();
      // Another job's clip, a path, or a name outside the spec is refused whole.
      expect(outputNamesRefusal(k, cut, ["hlc_zzzzzzzzzzzz.mp4"])).toMatch(/1 output name/);
      expect(outputNamesRefusal(k, cut, ["../hlc_aaaaaaaaaaaa.mp4"])).not.toBeNull();
      expect(outputNamesRefusal(k, cut, ["hlc_aaaaaaaaaaaa.mov"])).not.toBeNull();
    }
  });

  it("a blur pass writes its result and the blurred copy, nothing else (not even a clip its spec names)", () => {
    expect([...allowedOutputNames("blur", cut)].sort()).toEqual(["blurred.mp4", "result.json"]);
    expect(outputNamesRefusal("blur", cut, ["result.json", "blurred.mp4"])).toBeNull();
    expect(outputNamesRefusal("blur", cut, ["hlc_aaaaaaaaaaaa.mp4"])).toMatch(/1 output name/);
    expect(outputNamesRefusal("blur", null, ["raw.mp4"])).not.toBeNull();
    expect(isClipKind("blur")).toBe(false);
  });

  it("an id that is not a public id never becomes a file name, and nothing named is refused", () => {
    const odd = { cut: { reels: [{ reelId: "../../x", clips: [{ clipId: "a b" }] }] } };
    expect(clipFileIds("highlights", odd)).toEqual([]);
    expect(clipFileIds("highlights", null)).toEqual([]);
    expect(outputNamesRefusal("highlights", cut, [])).toBe("no output named");
  });
});

describe("metering per footage minute (G-5, ceil_minute_min10)", () => {
  it("rounds each job up to whole minutes, at least 10 once anything was read", () => {
    expect(ceilMinuteMin10(0)).toBe(0);
    expect(ceilMinuteMin10(null)).toBe(0);
    expect(ceilMinuteMin10(-30)).toBe(0);
    expect(ceilMinuteMin10(1)).toBe(10);
    expect(ceilMinuteMin10(600)).toBe(10);
    expect(ceilMinuteMin10(601)).toBe(11);
    expect(ceilMinuteMin10(3600)).toBe(60);
    expect(ceilMinuteMin10(5401)).toBe(91);
  });

  it("meters new footage only: a match and a trial day's analysis; never the fake", () => {
    expect(FOOTAGE_METERED_KINDS).toEqual(["match", "trial_analysis"]);
    expect(footageMinutesFor("match", "cloudrun", 3000)).toBe(50);
    expect(footageMinutesFor("trial_analysis", "cloudrun", 120)).toBe(10);
    expect(footageMinutesFor("match", "batch", 3000)).toBe(50);
    expect(footageMinutesFor("match", "fake", 3000)).toBe(0);
    // Work on footage already metered, or a skills clip (the short-video pool), is metered 0.
    const unmetered: VideoJobKind[] = ["highlights", "trial_clips", "skills", "blur"];
    for (const k of unmetered) expect(footageMinutesFor(k, "cloudrun", 3000)).toBe(0);
  });

  it("minutes are whole numbers, never a fraction", () => {
    for (const s of [1, 59, 61, 599, 601, 3599.4, 7200])
      expect(Number.isInteger(footageMinutesFor("match", "cloudrun", s))).toBe(true);
    expect(footageSecondsOf(3599.6)).toBe(3600);
    expect(footageSecondsOf(null)).toBe(0);
    expect(footageSecondsOf(-5)).toBe(0);
  });
});
