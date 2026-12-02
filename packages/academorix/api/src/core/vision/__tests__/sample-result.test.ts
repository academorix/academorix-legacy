import { describe, expect, it } from "vitest";

import { anySampleResult } from "../video";

/* The "Sample result" fold (G-15): the server's `sample` marks over a list, never a runner name. */
describe("anySampleResult", () => {
  it("is true when any result carries the server's mark", () => {
    expect(anySampleResult([{ sample: false }, { sample: true }])).toBe(true);
    expect(anySampleResult([{ sample: true }])).toBe(true);
  });

  it("is false when none does, for missing entries and for no list", () => {
    expect(anySampleResult([{ sample: false }, { sample: false }])).toBe(false);
    expect(anySampleResult([null, undefined])).toBe(false);
    expect(anySampleResult([])).toBe(false);
    expect(anySampleResult(null)).toBe(false);
    expect(anySampleResult(undefined)).toBe(false);
  });
});
