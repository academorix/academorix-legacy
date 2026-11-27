// Academorix file contract:
// Purpose: pins the per-kind runner flags and the server-side refusal of "cloudrun" before the video privacy assessment is signed.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  CLOUDRUN_NEEDS_ASSESSMENT,
  CLOUDRUN_UNAVAILABLE,
  cloudRunRefusal,
  RUNNER_FLAGS,
  RUNNER_VALUES,
  trialDayRefusal,
  VIDEO_RUNNER_KINDS,
} from "./runner-choice";

describe("one runner flag per kind of video work (ADR 0073)", () => {
  it("each kind has its own global flag; match keeps video.analysis.runner", () => {
    expect(RUNNER_FLAGS).toEqual({
      match: "video.analysis.runner",
      highlights: "video.highlights.runner",
      skills: "video.skills.runner",
      trialDay: "video.trialDay.runner",
    });
    expect(new Set(Object.values(RUNNER_FLAGS)).size).toBe(VIDEO_RUNNER_KINDS.length);
  });

  it("every kind accepts fake and cloudrun; only match keeps the local and batch runners", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      expect(RUNNER_VALUES[kind]).toContain("fake");
      expect(RUNNER_VALUES[kind]).toContain("cloudrun");
    }
    expect(RUNNER_VALUES.match).toEqual(["fake", "rfdetr", "batch", "cloudrun"]);
    for (const kind of ["highlights", "skills", "trialDay"] as const)
      expect(RUNNER_VALUES[kind]).toEqual(["fake", "cloudrun"]);
  });
});

describe("cloudrun is refused unless the video privacy assessment is signed", () => {
  it("without a signed assessment every kind refuses cloudrun, naming the assessment", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      const r = cloudRunRefusal({ kind, value: "cloudrun", assessmentSigned: false });
      expect(r, kind).toContain(CLOUDRUN_NEEDS_ASSESSMENT);
      // Even where the environment had a Cloud Run job, the unsigned assessment wins.
      expect(cloudRunRefusal({ kind, value: " cloudrun ", assessmentSigned: false }, true)).toBe(r);
    }
  });

  it("with a signed assessment it is still refused while no Cloud Run job is wired", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      const r = cloudRunRefusal({ kind, value: "cloudrun", assessmentSigned: true });
      expect(r, kind).toContain(CLOUDRUN_UNAVAILABLE);
      expect(r).not.toContain(CLOUDRUN_NEEDS_ASSESSMENT);
      expect(cloudRunRefusal({ kind, value: "cloudrun", assessmentSigned: true }, true)).toBeNull();
    }
  });

  it("names the kind in the refusal, so an operator sees which flag was set", () => {
    const unsigned = { value: "cloudrun", assessmentSigned: false } as const;
    expect(cloudRunRefusal({ kind: "match", ...unsigned })).toMatch(/^Video analysis runner/);
    expect(cloudRunRefusal({ kind: "highlights", ...unsigned })).toMatch(/^Highlight clip runner/);
    expect(cloudRunRefusal({ kind: "skills", ...unsigned })).toMatch(/^Skills scoring runner/);
    expect(cloudRunRefusal({ kind: "trialDay", ...unsigned })).toMatch(/^Trial day runner/);
  });

  it("any other value is left to the kind's own selection", () => {
    for (const kind of VIDEO_RUNNER_KINDS)
      for (const value of ["fake", "rfdetr", "batch", "gpu", ""])
        expect(
          cloudRunRefusal({ kind, value, assessmentSigned: false }),
          `${kind}:${value}`,
        ).toBeNull();
  });
});

describe("a trial day runs only fake or cloudrun", () => {
  it("refuses the local and batch runners whatever the store holds", () => {
    expect(trialDayRefusal("fake")).toBeNull();
    expect(trialDayRefusal(" cloudrun")).toBeNull();
    for (const bad of ["rfdetr", "batch", "gpu-cloud", ""])
      expect(trialDayRefusal(bad), bad).toMatch(/is not a trial day runner/);
    expect(trialDayRefusal("x".repeat(200))).toContain(`"${"x".repeat(20)}"`);
  });
});
