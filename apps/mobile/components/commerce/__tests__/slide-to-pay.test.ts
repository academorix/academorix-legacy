import { describe, expect, it } from "vitest";

import { canHoldToPay, canSlideToPay } from "../slide-to-pay";

describe("canHoldToPay", () => {
  const base = { flagOn: true, isRTL: true, screenReader: false, reduceMotion: false };
  it("is the RTL pilot, behind the flag", () => {
    expect(canHoldToPay(base)).toBe(true);
    expect(canHoldToPay({ ...base, flagOn: false })).toBe(false);
    expect(canHoldToPay({ ...base, isRTL: false })).toBe(false);
  });
  it("falls back to the button for screen readers and Reduce Motion", () => {
    expect(canHoldToPay({ ...base, screenReader: true })).toBe(false);
    expect(canHoldToPay({ ...base, reduceMotion: true })).toBe(false);
  });
});

describe("canSlideToPay", () => {
  it("needs the flag", () => {
    expect(canSlideToPay({ flagOn: false, isRTL: false, screenReader: false })).toBe(false);
    expect(canSlideToPay({ flagOn: true, isRTL: false, screenReader: false })).toBe(true);
  });
  it("falls back to the button for RTL and screen readers", () => {
    expect(canSlideToPay({ flagOn: true, isRTL: true, screenReader: false })).toBe(false);
    expect(canSlideToPay({ flagOn: true, isRTL: false, screenReader: true })).toBe(false);
  });
});
