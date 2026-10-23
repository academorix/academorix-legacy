import { describe, expect, it } from "vitest";

import { canSlideToPay } from "./slide-to-pay";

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
