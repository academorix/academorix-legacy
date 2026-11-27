// Academorix file contract:
// Purpose: pins the arithmetic of the operator's runs view: counts, GPU seconds, videos used and held, failures by code.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { describe, expect, it } from "vitest";

import {
  academyRow,
  estimatedCostMicros,
  monthOf,
  monthStart,
  perDaySeries,
  tallyFailures,
  type RunGroup,
} from "./operator-runs-rules";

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

describe("cost and the month card", () => {
  it("GPU seconds become micro-dollars at the hourly price, whole numbers, never negative", () => {
    expect(estimatedCostMicros(3600, 1_006_500)).toBe(1_006_500);
    expect(estimatedCostMicros(1800, 1_006_500)).toBe(503_250);
    expect(estimatedCostMicros(0, 1_006_500)).toBe(0);
    expect(estimatedCostMicros(-5, 1_006_500)).toBe(0);
    expect(estimatedCostMicros(1020, 1_006_500)).toBe(285_175);
  });

  it("an academy row carries the estimate of all its GPU seconds", () => {
    const row = academyRow(
      "ten_1",
      [g({ gpu_seconds: "900" }), g({ status: "failed", gpu_seconds: "120" })],
      1_006_500,
    )!;
    expect(row.estimatedCostMicros).toBe(estimatedCostMicros(1020, 1_006_500));
    expect(academyRow("ten_1", [g({ gpu_seconds: "900" })])!.estimatedCostMicros).toBe(0);
  });

  it("the fake runner's seconds are not a cost", () => {
    const row = academyRow(
      "ten_1",
      [g({ runner: "fake", gpu_seconds: "900" }), g({ runner: "batch", gpu_seconds: "3600" })],
      1_006_500,
    )!;
    expect(row.gpuSeconds).toBe(4500);
    expect(row.estimatedCostMicros).toBe(1_006_500);
  });

  it("the month is the UTC month, and starts on its first instant", () => {
    const d = new Date("2026-11-17T23:59:59Z");
    expect(monthOf(d)).toBe("2026-11");
    expect(monthStart(d).toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(monthOf(new Date("2026-12-01T00:00:00Z"))).toBe("2026-12");
  });

  it("14 days ending today, oldest first, zero where nothing ran", () => {
    const now = new Date("2026-11-17T10:00:00Z");
    const series = perDaySeries(
      new Map([
        ["2026-11-17", 3],
        ["2026-11-10", 1],
        ["2026-10-01", 9],
      ]),
      now,
    );
    expect(series).toHaveLength(14);
    expect(series[0]).toEqual({ day: "2026-11-04", runs: 0 });
    expect(series.at(-1)).toEqual({ day: "2026-11-17", runs: 3 });
    expect(series.find((x) => x.day === "2026-11-10")!.runs).toBe(1);
    expect(series.some((x) => x.day === "2026-10-01")).toBe(false);
  });
});
