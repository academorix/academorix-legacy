// Academorix file contract:
// Purpose: pins how match-video times are found in an answer: single times, ranges, hours, and what is not a time.
// Boundary: pure functions only.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { describe, expect, it } from "vitest";

import { findClockTimes, splitClockTimes } from "../clock-times";

describe("findClockTimes", () => {
  it("finds a time and a range, with the milliseconds they name", () => {
    const t = findClockTimes("A shot at 12:34 and a press 20:05–20:15 later.");
    expect(t.map((x) => [x.text, x.fromMs, x.toMs])).toEqual([
      ["12:34", 754_000, null],
      ["20:05–20:15", 1_205_000, 1_215_000],
    ]);
  });
  it("reads hours and the other dashes", () => {
    expect(findClockTimes("at 1:02:03")[0]).toMatchObject({ fromMs: 3_723_000 });
    expect(findClockTimes("00:10 - 00:20")[0]).toMatchObject({ fromMs: 10_000, toMs: 20_000 });
    expect(findClockTimes("00:10—00:20")[0]).toMatchObject({ toMs: 20_000 });
  });
  it("is not a clock: seconds past 59, decimals, longer numbers, ratios in words", () => {
    for (const s of ["12:75", "3.14:15", "1234:56:78:9", "score 2:1", "ratio 10:3", "v1:2.0"])
      expect(findClockTimes(s), s).toEqual([]);
  });
  it("a time of day is not a match time", () => {
    for (const s of [
      "see you at 10:30 am",
      "7:05 PM",
      "6:45 p.m. tonight",
      "10:30-11:30 am",
      "9:00 – 10:15 PM",
    ])
      expect(findClockTimes(s), s).toEqual([]);
    expect(findClockTimes("shot at 10:30 and lunch at 1:15 pm")).toHaveLength(1);
  });
  it("a range that runs backwards keeps only its first time", () => {
    const t = findClockTimes("from 20:05–10:00");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ text: "20:05", toMs: null });
  });
});

describe("splitClockTimes", () => {
  it("cuts the text around the times and loses nothing", () => {
    const text = "Shot at 12:34, press 20:05–20:15.";
    const parts = splitClockTimes(text);
    expect(parts.map((p) => (p.kind === "text" ? p.text : p.text)).join("")).toBe(text);
    expect(parts.filter((p) => p.kind === "time")).toHaveLength(2);
  });
  it("a text with no time is one piece", () => {
    expect(splitClockTimes("Nothing here.")).toEqual([{ kind: "text", text: "Nothing here." }]);
    expect(splitClockTimes("")).toEqual([]);
  });
});
