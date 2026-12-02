import { describe, expect, it } from "vitest";

import { metricDelta } from "../metric-delta";

describe("metricDelta", () => {
  it("reads a count as the relative change in whole percent", () => {
    expect(metricDelta({ value: 125, previous: 100 })).toEqual({
      diff: 25,
      change: 0.25,
      direction: "up",
      tone: "up",
    });
    expect(metricDelta({ value: 75, previous: 100 })).toMatchObject({
      diff: -25,
      direction: "down",
      tone: "down",
    });
  });

  it("reads a percent figure as percentage points of a fraction", () => {
    expect(metricDelta({ value: 0.52, previous: 0.4 }, "percent")).toMatchObject({
      diff: 12,
      direction: "up",
    });
    expect(metricDelta({ value: 0.4, previous: 0.52 }, "percent")).toMatchObject({
      diff: -12,
      direction: "down",
    });
  });

  it("treats money like a count (the change is relative, never an amount)", () => {
    expect(metricDelta({ value: 150_00, previous: 100_00 }, "money")).toMatchObject({ diff: 50 });
  });

  it("measures against the size of a negative previous value", () => {
    expect(metricDelta({ value: -50, previous: -100 })).toMatchObject({
      diff: 50,
      direction: "up",
    });
  });

  it("flips the tone when less is good, and is neutral when neither way is", () => {
    expect(metricDelta({ value: 80, previous: 100 }, "count", "down")).toMatchObject({
      direction: "down",
      tone: "up",
    });
    expect(metricDelta({ value: 120, previous: 100 }, "count", "down")).toMatchObject({
      direction: "up",
      tone: "down",
    });
    expect(metricDelta({ value: 120, previous: 100 }, "count", "neither")).toMatchObject({
      direction: "up",
      tone: "neutral",
    });
  });

  it("is flat and neutral when the change rounds to nothing, never -0", () => {
    const d = metricDelta({ value: 1000, previous: 1001 });
    expect(d).toMatchObject({ direction: "flat", tone: "neutral" });
    expect(Object.is(d?.diff, 0)).toBe(true);
  });

  it("has nothing to compare for missing or non-finite figures", () => {
    expect(metricDelta({ value: null, previous: 10 })).toBeNull();
    expect(metricDelta({ value: 10, previous: undefined })).toBeNull();
    expect(metricDelta({ value: Number.NaN, previous: 10 })).toBeNull();
    expect(metricDelta({ value: 10, previous: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it("has no percentage for a count or money change from zero, but a percent figure does", () => {
    expect(metricDelta({ value: 5, previous: 0 })).toBeNull();
    expect(metricDelta({ value: 5, previous: 0 }, "money")).toBeNull();
    expect(metricDelta({ value: 0.05, previous: 0 }, "percent")).toMatchObject({ diff: 5 });
  });
});
