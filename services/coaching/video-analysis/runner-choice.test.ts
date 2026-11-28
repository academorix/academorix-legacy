// Academorix file contract:
// Purpose: pins the per-kind runner flags, the server-side refusal of "cloudrun" before the video privacy assessment is signed, and of "cloudrun-gpu" before the EU / US transfer is assessed too, and which GPU job a choice uses.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  choiceGates,
  chooseGpuJobs,
  CLOUDRUN_NEEDS_ASSESSMENT,
  CLOUDRUN_UNAVAILABLE,
  cloudRunRefusal,
  cloudRunRunnerOfRow,
  GPU_NEEDS_TRANSFER_ASSESSMENT,
  GPU_UNAVAILABLE,
  isCloudRunRunner,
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

  it("every kind accepts fake, cloudrun and cloudrun-gpu; only match keeps the local and batch runners", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      expect(RUNNER_VALUES[kind]).toContain("fake");
      expect(RUNNER_VALUES[kind]).toContain("cloudrun");
      expect(RUNNER_VALUES[kind]).toContain("cloudrun-gpu");
    }
    expect(RUNNER_VALUES.match).toEqual(["fake", "rfdetr", "batch", "cloudrun", "cloudrun-gpu"]);
    for (const kind of ["highlights", "skills", "trialDay"] as const)
      expect(RUNNER_VALUES[kind]).toEqual(["fake", "cloudrun", "cloudrun-gpu"]);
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

describe("cloudrun-gpu (the EU GPU job) needs the signed assessment AND the transfer assessment", () => {
  it("without a signed assessment every kind refuses it, naming the assessment, whatever else is on", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      const r = cloudRunRefusal(
        { kind, value: "cloudrun-gpu", assessmentSigned: false, gpuTransferAssessed: true },
        true,
      );
      expect(r, kind).toContain(CLOUDRUN_NEEDS_ASSESSMENT);
      expect(r).toContain('runner "cloudrun-gpu"');
    }
  });

  it("with the assessment signed but the transfer not assessed (or not read), it is refused", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      for (const gpuTransferAssessed of [false, undefined]) {
        const r = cloudRunRefusal(
          { kind, value: " cloudrun-gpu ", assessmentSigned: true, gpuTransferAssessed },
          true,
        );
        expect(r, kind).toContain(GPU_NEEDS_TRANSFER_ASSESSMENT);
      }
    }
  });

  it("with both, it is still refused while no GPU job is wired, then allowed", () => {
    for (const kind of VIDEO_RUNNER_KINDS) {
      const both = {
        kind,
        value: "cloudrun-gpu",
        assessmentSigned: true,
        gpuTransferAssessed: true,
      };
      expect(cloudRunRefusal(both), kind).toContain(GPU_UNAVAILABLE);
      expect(cloudRunRefusal(both)).not.toContain(CLOUDRUN_UNAVAILABLE);
      expect(cloudRunRefusal(both, true)).toBeNull();
    }
  });

  it("the transfer assessment is never asked of the Doha CPU job", () => {
    expect(
      cloudRunRefusal(
        { kind: "match", value: "cloudrun", assessmentSigned: true, gpuTransferAssessed: false },
        true,
      ),
    ).toBeNull();
  });

  it("the selectors take the server's gates only, false unless read as on", () => {
    expect(choiceGates({ kind: "match", value: "cloudrun-gpu", assessmentSigned: true })).toEqual({
      assessmentSigned: true,
      gpuTransferAssessed: false,
      usFallback: false,
    });
    expect(
      choiceGates({
        kind: "skills",
        value: "cloudrun-gpu",
        assessmentSigned: true,
        gpuTransferAssessed: true,
        usFallback: true,
      }),
    ).toEqual({ assessmentSigned: true, gpuTransferAssessed: true, usFallback: true });
  });
});

describe("which GPU job a choice uses (the US fallback is off by default)", () => {
  it("the EU job; the US job never while video.gpu.usFallback is off, wired or not", () => {
    expect(chooseGpuJobs("eu", "us", false)).toEqual({ primary: "eu", fallback: null });
    expect(chooseGpuJobs(null, "us", false)).toEqual({ primary: null, fallback: null });
  });

  it("with the switch on, the US job is the fallback, or the job while the EU job isn't wired", () => {
    expect(chooseGpuJobs("eu", "us", true)).toEqual({ primary: "eu", fallback: "us" });
    expect(chooseGpuJobs(null, "us", true)).toEqual({ primary: "us", fallback: null });
    expect(chooseGpuJobs("eu", null, true)).toEqual({ primary: "eu", fallback: null });
    expect(chooseGpuJobs(null, null, true)).toEqual({ primary: null, fallback: null });
  });
});

describe("the Cloud Run runners", () => {
  it("are the CPU job and the GPU job; a stored row names which ran it", () => {
    expect(isCloudRunRunner("cloudrun")).toBe(true);
    expect(isCloudRunRunner(" cloudrun-gpu")).toBe(true);
    for (const v of ["fake", "batch", "rfdetr", "gpu", "", null, undefined])
      expect(isCloudRunRunner(v), String(v)).toBe(false);
    expect(cloudRunRunnerOfRow("cloudrun-gpu")).toBe("cloudrun-gpu");
    expect(cloudRunRunnerOfRow("cloudrun")).toBe("cloudrun");
    // A row from before the GPU job (or none) is the CPU job's.
    expect(cloudRunRunnerOfRow(null)).toBe("cloudrun");
  });
});

describe("a trial day runs only fake or a Cloud Run job", () => {
  it("refuses the local and batch runners whatever the store holds", () => {
    expect(trialDayRefusal("fake")).toBeNull();
    expect(trialDayRefusal(" cloudrun")).toBeNull();
    expect(trialDayRefusal("cloudrun-gpu")).toBeNull();
    for (const bad of ["rfdetr", "batch", "gpu-cloud", ""])
      expect(trialDayRefusal(bad), bad).toMatch(/is not a trial day runner/);
    expect(trialDayRefusal("x".repeat(200))).toContain(`"${"x".repeat(20)}"`);
  });
});
