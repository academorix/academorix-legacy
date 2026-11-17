// Academorix file contract:
// Purpose: pins the arithmetic of the operator's runs view: counts, GPU seconds, videos used and held, failures by code.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { describe, expect, it } from "vitest";

import { academyRow, tallyFailures, type RunGroup } from "./operator-runs-rules";

const g = (over: Partial<RunGroup>): RunGroup => ({
  status: "succeeded",
  runner: "batch",
  error_code: null,
  runs: "1",
  gpu_seconds: "0",
  credits: "0",
  ...over,
});

describe("academyRow", () => {
  it("is null when nothing ran", () => {
    expect(academyRow("ten_1", [])).toBeNull();
  });

  it("counts runs by state and adds GPU seconds and credits", () => {
    const row = academyRow("ten_1", [
      g({ status: "succeeded", runs: "3", gpu_seconds: "900" }),
      g({ status: "failed", error_code: "runner_failed", runs: "2", gpu_seconds: "120" }),
      g({ status: "running", runs: "1" }),
      g({ status: "queued", runs: "1" }),
    ])!;
    expect(row).toMatchObject({
      tenantId: "ten_1",
      name: "",
      runs: 7,
      succeeded: 3,
      failed: 2,
      open: 2,
      gpuSeconds: 1020,
      credits: 0,
    });
  });

  it("videos: only real runners count; used = settled, held = open; the fake never does", () => {
    const row = academyRow("ten_1", [
      g({ runner: "batch", status: "succeeded", runs: "4" }),
      g({ runner: "rfdetr", status: "succeeded", runs: "1" }),
      g({ runner: "fake", status: "succeeded", runs: "9" }),
      g({ runner: "batch", status: "running", runs: "2" }),
      g({ runner: "fake", status: "running", runs: "3" }),
      g({ runner: "batch", status: "failed", runs: "5" }),
    ])!;
    expect(row.videosUsed).toBe(5);
    expect(row.videosHeld).toBe(2);
    expect(row.runs).toBe(24);
  });

  it("reads the text numbers the database sends, and credits stay a plain sum", () => {
    const row = academyRow("ten_1", [g({ runs: "10", gpu_seconds: "36000", credits: "7" })])!;
    expect([row.runs, row.gpuSeconds, row.credits]).toEqual([10, 36000, 7]);
  });
});

describe("tallyFailures", () => {
  it("adds failed runs by stable code across academies, 'unknown' when none is recorded", () => {
    const tally = new Map<string, number>();
    tallyFailures(tally, [
      g({ status: "failed", error_code: "runner_failed", runs: "2" }),
      g({ status: "failed", error_code: null, runs: "1" }),
      g({ status: "succeeded", runs: "9" }),
    ]);
    tallyFailures(tally, [
      g({ status: "failed", error_code: "runner_failed", runs: "3" }),
      g({ status: "failed", runner: "fake", error_code: "invalid_result", runs: "1" }),
    ]);
    expect([...tally]).toEqual([
      ["runner_failed", 5],
      ["unknown", 1],
      ["invalid_result", 1],
    ]);
  });
});
