import { describe, expect, it } from "vitest";

import { nextRating } from "../rating-step";

describe("nextRating", () => {
  it("starts an unrated attribute at the midpoint", () => {
    expect(nextRating(null, 1, 1, 10)).toBe(6);
    expect(nextRating(null, 99, 1, 5)).toBe(3);
  });
  it("clamps to the range", () => {
    expect(nextRating(9, 14, 1, 10)).toBe(10);
    expect(nextRating(3, -2, 1, 10)).toBe(1);
  });
  it("reports no change at a boundary", () => {
    expect(nextRating(10, 11, 1, 10)).toBeNull();
    expect(nextRating(1, 0, 1, 10)).toBeNull();
  });
  it("steps inside the range", () => {
    expect(nextRating(4, 5, 1, 10)).toBe(5);
  });
});
