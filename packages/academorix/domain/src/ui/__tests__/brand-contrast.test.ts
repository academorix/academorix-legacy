import { describe, expect, it } from "vitest";

import {
  MARK_INK_DARK,
  MARK_INK_LIGHT,
  contrastRatio,
  markInk,
  relativeLuminance,
} from "../brand-contrast";

describe("markInk", () => {
  it("is dark on light colours and light on dark colours", () => {
    expect(markInk("#FFFFFF")).toBe(MARK_INK_DARK);
    expect(markInk("#FFE600")).toBe(MARK_INK_DARK);
    expect(markInk("#C6FF3D")).toBe(MARK_INK_DARK);
    expect(markInk("#00FFFF")).toBe(MARK_INK_DARK);
    expect(markInk("#000000")).toBe(MARK_INK_LIGHT);
    expect(markInk("#0B3D2E")).toBe(MARK_INK_LIGHT);
    expect(markInk("#1E3A8A")).toBe(MARK_INK_LIGHT);
    expect(markInk("#7F1D1D")).toBe(MARK_INK_LIGHT);
  });

  it("reads mid-tones by the better ratio", () => {
    expect(markInk("#808080")).toBe(MARK_INK_DARK);
    expect(markInk("#E11D48")).toBe(MARK_INK_LIGHT);
    expect(markInk("#F97316")).toBe(MARK_INK_DARK);
  });

  it("accepts short hex and a missing hash", () => {
    expect(markInk("#fff")).toBe(MARK_INK_DARK);
    expect(markInk("000")).toBe(MARK_INK_LIGHT);
  });

  it("falls back to white for nothing or nonsense", () => {
    expect(markInk(null)).toBe(MARK_INK_LIGHT);
    expect(markInk(undefined)).toBe(MARK_INK_LIGHT);
    expect(markInk("rebeccapurple")).toBe(MARK_INK_LIGHT);
  });

  it("always gives at least 4.4:1 across the colour cube (brand ink is not pure black; the worst case is about 4.48)", () => {
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
          expect(contrastRatio(hex, markInk(hex))).toBeGreaterThanOrEqual(4.4);
        }
  });
});

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 3);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });
});
