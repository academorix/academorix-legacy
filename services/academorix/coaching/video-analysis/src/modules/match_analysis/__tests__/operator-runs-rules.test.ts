// Academorix file contract:
// Purpose: pins the arithmetic of the operator's runs view: counts, GPU seconds, videos used and held, failures by code.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { describe, expect, it } from "vitest";

import {
  academyRow,
  addKindTotals,
  estimatedCostMicros,
  monthOf,
  monthStart,
  perDaySeries,
  pricedSpendMicros,
  runCostMicros,
  runnerMicrosPerHour,
  tallyFailures,
  type RunGroup,
} from "../functions/operator-runs-rules.function";
import type { VideoRunsKindWire } from "../functions/operator-runs-wire.function";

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

  it("the CPU job (cloudrun) has no price yet: never estimated at the GPU's price (ACA-907)", () => {
    expect(runnerMicrosPerHour("cloudrun", 1_006_500)).toBeNull();
    expect(runnerMicrosPerHour("fake", 1_006_500)).toBe(0);
    expect(runnerMicrosPerHour("batch", 1_006_500)).toBe(1_006_500);
    expect(runnerMicrosPerHour("rfdetr", 1_006_500)).toBe(1_006_500);
    expect(runCostMicros("cloudrun", 3600, 1_006_500)).toBeNull();
    expect(runCostMicros("fake", 3600, 1_006_500)).toBe(0);
    expect(runCostMicros("batch", 3600, 1_006_500)).toBe(1_006_500);
  });

  it("an academy row leaves the CPU job's seconds out of the cost and counts its runs as not priced", () => {
    const row = academyRow(
      "ten_1",
      [
        g({ runner: "batch", gpu_seconds: "3600" }),
        g({ runner: "cloudrun", runs: "2", gpu_seconds: "7200" }),
        g({ runner: "cloudrun", status: "failed", error_code: "timeout", gpu_seconds: "60" }),
        g({ runner: "fake", runs: "4", gpu_seconds: "900" }),
      ],
      1_006_500,
    )!;
    expect(row.gpuSeconds).toBe(3600 + 7200 + 60 + 900);
    expect(row.estimatedCostMicros).toBe(1_006_500);
    expect(row.unpricedRuns).toBe(3);
    // The CPU job is a real runner: its settled runs use videos like the GPU's.
    expect(row.videosUsed).toBe(1 + 2);
    expect(academyRow("ten_1", [g({ runner: "batch" })])!.unpricedRuns).toBe(0);
  });

  it("the EU GPU job (cloudrun-gpu) has no price yet: never at the AWS GPU's or the CPU job's rate", () => {
    expect(runnerMicrosPerHour("cloudrun-gpu", 1_006_500)).toBeNull();
    expect(runnerMicrosPerHour("cloudrun-gpu", 1_006_500, 1_250_000)).toBeNull();
    expect(runCostMicros("cloudrun-gpu", 3600, 1_006_500, 1_250_000)).toBeNull();
    const row = academyRow(
      "ten_1",
      [
        g({ runner: "batch", gpu_seconds: "3600" }),
        g({ runner: "cloudrun-gpu", runs: "2", gpu_seconds: "7200" }),
      ],
      1_006_500,
    )!;
    expect(row.estimatedCostMicros).toBe(1_006_500);
    expect(row.unpricedRuns).toBe(2);
    // A real runner: its settled runs use videos like the CPU job's.
    expect(row.videosUsed).toBe(1 + 2);
    expect(
      pricedSpendMicros(
        [
          { runner: "batch", gpu_seconds: "1800" },
          { runner: "cloudrun-gpu", gpu_seconds: "36000" },
        ],
        1_006_500,
        1_250_000,
      ),
    ).toBe(503_250);
  });

  it("the month's spend counts priced runners only", () => {
    expect(
      pricedSpendMicros(
        [
          { runner: "batch", gpu_seconds: "1800" },
          { runner: "rfdetr", gpu_seconds: "1800" },
          { runner: "cloudrun", gpu_seconds: "36000" },
          { runner: "fake", gpu_seconds: "36000" },
        ],
        1_006_500,
      ),
    ).toBe(1_006_500);
    expect(pricedSpendMicros([], 1_006_500)).toBe(0);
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

describe("metering per footage minute and the CPU job's rate (G-5, G-6, ACA-907)", () => {
  const AED = { currency: "AED" as const, minor: 48 };

  it("once an operator sets the CPU job's rate, its seconds are estimated at that rate, not the GPU's", () => {
    expect(runnerMicrosPerHour("cloudrun", 1_006_500, 1_250_000)).toBe(1_250_000);
    expect(runCostMicros("cloudrun", 7200, 1_006_500, 1_250_000)).toBe(2_500_000);
    const row = academyRow(
      "ten_1",
      [
        g({ runner: "batch", gpu_seconds: "3600" }),
        g({ runner: "cloudrun", runs: "2", gpu_seconds: "7200" }),
      ],
      1_006_500,
      { cloudRunMicrosPerHour: 1_250_000 },
    )!;
    expect(row.estimatedCostMicros).toBe(1_006_500 + 2_500_000);
    expect(row.unpricedRuns).toBe(0);
    expect(
      pricedSpendMicros(
        [
          { runner: "batch", gpu_seconds: "3600" },
          { runner: "cloudrun", gpu_seconds: "3600" },
        ],
        1_006_500,
        1_250_000,
      ),
    ).toBe(1_006_500 + 1_250_000);
  });

  it("an academy's footage minutes add up; no price set means no amount, never 0", () => {
    const groups = [
      g({ runner: "cloudrun", kind: "match", footage_minutes: "91" }),
      g({ runner: "cloudrun", kind: "trial_analysis", footage_minutes: "10" }),
      g({ runner: "cloudrun", kind: "highlights", footage_minutes: "0" }),
    ];
    const unpriced = academyRow("ten_1", groups, 1_006_500)!;
    expect(unpriced.footageMinutes).toBe(101);
    expect(unpriced.footageAmountMinor).toBeNull();
    const priced = academyRow("ten_1", groups, 1_006_500, { footagePrice: AED })!;
    expect(priced.footageAmountMinor).toBe(101 * 48);
    expect(Number.isInteger(priced.footageAmountMinor)).toBe(true);
  });

  it("videos: only the kinds paid in videos count (a match, a trial day's analysis)", () => {
    const row = academyRow("ten_1", [
      g({ runner: "cloudrun", kind: "match", runs: "2" }),
      g({ runner: "cloudrun", kind: "trial_analysis", runs: "1" }),
      g({ runner: "cloudrun", kind: "highlights", runs: "5" }),
      g({ runner: "cloudrun", kind: "skills", runs: "7" }),
      g({ runner: "cloudrun", kind: "trial_clips", status: "running", runs: "1" }),
    ])!;
    expect(row.videosUsed).toBe(3);
    expect(row.videosHeld).toBe(0);
    expect(row.runs).toBe(16);
  });

  it("totals per kind add runs, footage minutes and compute seconds across academies", () => {
    const into = new Map<string, VideoRunsKindWire>();
    addKindTotals(into, [
      g({ kind: "match", runs: "2", footage_minutes: "120", gpu_seconds: "7000" }),
      g({ runs: "1", footage_minutes: "60", gpu_seconds: "100" }),
      g({ kind: "skills", runs: "3", gpu_seconds: "90" }),
      g({ kind: "unknown-kind", runs: "9" }),
    ]);
    addKindTotals(into, [g({ kind: "skills", runs: "1", gpu_seconds: "10" })]);
    expect(into.get("match")).toEqual({
      kind: "match",
      runs: 3,
      footageMinutes: 180,
      computeSeconds: 7100,
    });
    expect(into.get("skills")).toEqual({
      kind: "skills",
      runs: 4,
      footageMinutes: 0,
      computeSeconds: 100,
    });
    expect(into.has("unknown-kind")).toBe(false);
  });
});
