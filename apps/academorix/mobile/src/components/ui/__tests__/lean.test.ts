import { beforeEach, describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({ I18nManager: { isRTL: false } }));
vi.mock("react-native", () => rn);

import { LEAN, counterLeanSkew, leanSkew } from "../lean";

describe("the brand lean", () => {
  beforeEach(() => {
    rn.I18nManager.isRTL = false;
  });

  it("leans forward left to right and the text inside it stands upright", () => {
    expect(leanSkew()).toBe(`-${LEAN}`);
    expect(counterLeanSkew()).toBe(LEAN);
  });

  it("mirrors in right to left layouts", () => {
    rn.I18nManager.isRTL = true;
    expect(leanSkew()).toBe(LEAN);
    expect(counterLeanSkew()).toBe(`-${LEAN}`);
  });

  it("the shape and its text always cancel out", () => {
    for (const rtl of [false, true]) {
      rn.I18nManager.isRTL = rtl;
      expect(parseFloat(leanSkew()) + parseFloat(counterLeanSkew())).toBe(0);
    }
  });
});
