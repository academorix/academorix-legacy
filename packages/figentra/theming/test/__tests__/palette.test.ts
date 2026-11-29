import { describe, expect, it } from "vitest";

import { brandPalette, PALETTE_STEPS, parseColor } from "../../src";

describe("brandPalette", () => {
  it("builds eleven shades, light to dark, on the primary's hue", () => {
    const p = brandPalette("#0E7C66")!;
    expect(Object.keys(p.shades).map(Number)).toEqual([...PALETTE_STEPS]);
    const ls = PALETTE_STEPS.map((s) => parseColor(p.shades[s])!.l);
    for (let i = 1; i < ls.length; i++) expect(ls[i]!).toBeLessThan(ls[i - 1]!);
    expect(p.shades[50]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("pairs each mode's fill with a readable foreground", () => {
    const p = brandPalette("#0E7C66")!;
    expect(p.light.ratio).toBeGreaterThanOrEqual(4.5);
    expect(p.dark.ratio).toBeGreaterThanOrEqual(3);
    expect(p.secondary).not.toBe(p.light.fill);
  });

  it("rejects what isn't a colour", () => {
    expect(brandPalette("teal-ish")).toBeNull();
  });
});
