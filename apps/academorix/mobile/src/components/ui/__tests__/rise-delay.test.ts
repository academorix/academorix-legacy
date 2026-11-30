import { describe, expect, it } from "vitest";

import { RISE } from "@/src/constants/motion-tokens.constant";

import { riseDelayMs } from "../rise-delay";

describe("riseDelayMs", () => {
  it("the first block waits only its own delay", () => {
    expect(riseDelayMs(0, false)).toBe(RISE.firstDelayMs);
  });

  it("each later block starts one stagger after the one before", () => {
    expect(riseDelayMs(1, false) - riseDelayMs(0, false)).toBe(RISE.staggerMs);
    expect(riseDelayMs(3, false)).toBe(RISE.firstDelayMs + 3 * RISE.staggerMs);
  });

  it("the stagger never grows past the cap", () => {
    expect(riseDelayMs(100, false)).toBe(RISE.firstDelayMs + RISE.maxStaggerMs);
    expect(riseDelayMs(100, false) - riseDelayMs(0, false)).toBeLessThanOrEqual(RISE.maxStaggerMs);
  });

  it("reduced motion has no wait", () => {
    expect(riseDelayMs(0, true)).toBe(0);
    expect(riseDelayMs(7, true)).toBe(0);
  });

  it("a bad index counts as the first block", () => {
    expect(riseDelayMs(-2, false)).toBe(RISE.firstDelayMs);
    expect(riseDelayMs(Number.NaN, false)).toBe(RISE.firstDelayMs);
  });
});
