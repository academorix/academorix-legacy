import { describe, expect, it } from "vitest";

import {
  isSampleResult,
  mayLeaveVideoAnalysis,
  resultRun,
  SAMPLE_DETECTOR,
  SAMPLE_MOMENT_REFUSED,
  SAMPLE_RUNNER,
} from "../functions/sample-result.function";

/*
 * The "Sample result" marker's rule (G-15): pure, no Encore runtime. The reads that carry it are
 * covered where each lives (video, highlights, skills and trial-day suites).
 */

describe("isSampleResult", () => {
  it("is true for the demo engine's runner", () => {
    expect(isSampleResult(SAMPLE_RUNNER)).toBe(true);
    expect(isSampleResult("fake")).toBe(true);
  });

  it("is false for the real runners", () => {
    expect(isSampleResult("rfdetr")).toBe(false);
    expect(isSampleResult("batch")).toBe(false);
    expect(isSampleResult("rfdetr", "rf-detr")).toBe(false);
  });

  it("is true for any runner when the detector is the scripted one (trial day)", () => {
    expect(isSampleResult("batch", SAMPLE_DETECTOR)).toBe(true);
    expect(isSampleResult("rfdetr", "fake")).toBe(true);
  });

  it("is false when nothing has run yet", () => {
    expect(isSampleResult(null)).toBe(false);
    expect(isSampleResult(undefined, "fake")).toBe(false);
    expect(isSampleResult("")).toBe(false);
  });
});

describe("resultRun", () => {
  const at = (iso: string) => new Date(iso);

  it("takes the newest run that succeeded, whatever the order", () => {
    const runs = [
      { runner: "fake", status: "succeeded", createdAt: at("2026-11-01T10:00:00Z") },
      { runner: "batch", status: "succeeded", createdAt: at("2026-11-02T10:00:00Z") },
      { runner: "fake", status: "failed", createdAt: at("2026-11-03T10:00:00Z") },
    ];
    expect(resultRun(runs)?.runner).toBe("batch");
    expect(resultRun([...runs].reverse())?.runner).toBe("batch");
  });

  it("keeps a sample label while a real retry is still running", () => {
    const runs = [
      { runner: "fake", status: "succeeded", createdAt: at("2026-11-01T10:00:00Z") },
      { runner: "batch", status: "running", createdAt: at("2026-11-02T10:00:00Z") },
    ];
    expect(isSampleResult(resultRun(runs)?.runner)).toBe(true);
  });

  it("falls back to the newest run, and to null with none", () => {
    const runs = [
      { runner: "fake", status: "queued", createdAt: at("2026-11-01T10:00:00Z") },
      { runner: "batch", status: "failed", createdAt: at("2026-11-02T10:00:00Z") },
    ];
    expect(resultRun(runs)?.runner).toBe("batch");
    expect(resultRun([])).toBeNull();
  });
});

describe("mayLeaveVideoAnalysis", () => {
  it("keeps a sample inside video-analysis: no development record, no Coach Studio board", () => {
    expect(mayLeaveVideoAnalysis(isSampleResult(SAMPLE_RUNNER))).toBe(false);
    expect(mayLeaveVideoAnalysis(isSampleResult("batch", SAMPLE_DETECTOR))).toBe(false);
  });

  it("lets a real engine's result through", () => {
    expect(mayLeaveVideoAnalysis(isSampleResult("batch"))).toBe(true);
    expect(mayLeaveVideoAnalysis(isSampleResult("rfdetr"))).toBe(true);
  });

  it("the refused open says why, in the label's own words", () => {
    expect(SAMPLE_MOMENT_REFUSED).toMatch(
      /sample result made by the demo engine, not from your video/,
    );
  });
});
