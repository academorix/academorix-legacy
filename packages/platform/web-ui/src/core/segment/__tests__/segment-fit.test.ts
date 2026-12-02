import { describe, expect, it } from "vitest";

import { segmentFits } from "../segment-fit";

describe("segmentFits", () => {
  it("equal parts: the widest label times the count must fit", () => {
    expect(segmentFits({ widths: [80, 80, 80], available: 240, equalParts: true })).toBe(true);
    expect(segmentFits({ widths: [60, 120, 60], available: 360, equalParts: true })).toBe(true);
    expect(segmentFits({ widths: [60, 120, 60], available: 359, equalParts: true })).toBe(false);
  });

  it("natural widths: the sum must fit", () => {
    expect(segmentFits({ widths: [60, 120, 60], available: 240, equalParts: false })).toBe(true);
    expect(segmentFits({ widths: [60, 120, 60], available: 239, equalParts: false })).toBe(false);
  });

  it("unmeasured or empty counts as fitting", () => {
    expect(segmentFits({ widths: [500], available: 0, equalParts: true })).toBe(true);
    expect(segmentFits({ widths: [], available: 10, equalParts: true })).toBe(true);
  });
});
