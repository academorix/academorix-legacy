// Academorix file contract:
// Purpose: pins the kill switches a running video job answers to (ACA-2506): the academy switch of each kind (video.analysis for a match and its blur, both video switches for a highlight cut, skills and trial day their own; an unknown blur owner fails closed), the global signed assessment for every Cloud Run job, the global GPU transfer assessment for a GPU job only, and a global switch the store couldn't answer is unknown (the worker retries), never off.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B)

import { describe, expect, it } from "vitest";

import { VIDEO_JOB_KINDS } from "../../kind/functions/kind-jobs-rules.function";
import {
  academySwitchesFor,
  globalSwitchAnswer,
  killSwitchReason,
  SWITCHED_OFF,
} from "../functions/kill-switch-rules.function";

const ALL_ON = { academyOn: true, assessmentSigned: true, gpuTransferAssessed: true };

describe("the academy switch each kind of job answers to", () => {
  it("a match video.analysis; a highlight cut both; skills and trial day their own", () => {
    expect(academySwitchesFor("match", null)).toEqual(["video.analysis"]);
    expect(academySwitchesFor("highlights", null)).toEqual(["video.analysis", "video.highlights"]);
    expect(academySwitchesFor("skills", null)).toEqual(["video.skillsChallenges"]);
    expect(academySwitchesFor("trial_analysis", null)).toEqual(["video.trialDay"]);
    expect(academySwitchesFor("trial_clips", null)).toEqual(["video.trialDay"]);
  });

  it("a blur pass follows its owner; an owner it doesn't know fails closed", () => {
    expect(academySwitchesFor("blur", "vmt_0000000000aa")).toEqual(["video.analysis"]);
    expect(academySwitchesFor("blur", "ska_0000000000aa")).toEqual(["video.skillsChallenges"]);
    expect(academySwitchesFor("blur", "vts_0000000000aa")).toEqual(["video.trialDay"]);
    for (const owner of [null, "", "hlr_0000000000aa", " vmt_0000000000aa"])
      expect(academySwitchesFor("blur", owner), String(owner)).toBeNull();
  });

  it("every kind has an answer", () => {
    for (const kind of VIDEO_JOB_KINDS)
      expect(academySwitchesFor(kind, "vmt_0000000000aa"), kind).not.toEqual([]);
  });
});

describe("why a running job stops", () => {
  it("the academy switch off stops any job, on any runner", () => {
    for (const runner of ["cloudrun", "cloudrun-gpu", "batch"])
      expect(killSwitchReason(runner, { ...ALL_ON, academyOn: false }), runner).toBe(
        "academy_switched_off",
      );
  });

  it("the signed assessment withdrawn stops every Cloud Run job, CPU and GPU", () => {
    for (const runner of ["cloudrun", "cloudrun-gpu", " cloudrun "])
      expect(killSwitchReason(runner, { ...ALL_ON, assessmentSigned: false }), runner).toBe(
        "assessment_unsigned",
      );
  });

  it("the GPU transfer switch off stops a GPU job only; the Doha CPU job runs on", () => {
    const off = { ...ALL_ON, gpuTransferAssessed: false };
    expect(killSwitchReason("cloudrun-gpu", off)).toBe("gpu_switched_off");
    expect(killSwitchReason("cloudrun", off)).toBeNull();
  });

  it("every switch on: nothing stops; the job's code is switched_off", () => {
    for (const runner of ["cloudrun", "cloudrun-gpu"])
      expect(killSwitchReason(runner, ALL_ON), runner).toBeNull();
    expect(SWITCHED_OFF).toBe("switched_off");
  });
});

describe("a global switch as the flag store answered it", () => {
  it("read from the store: its value, on or off", () => {
    expect(globalSwitchAnswer({ on: true, source: "store" })).toBe(true);
    expect(globalSwitchAnswer({ on: false, source: "store" })).toBe(false);
  });

  it("only the catalogue default served (the store unreadable): unknown, never off or on", () => {
    expect(globalSwitchAnswer({ on: false, source: "defaults" })).toBeNull();
    expect(globalSwitchAnswer({ on: true, source: "defaults" })).toBeNull();
  });
});
