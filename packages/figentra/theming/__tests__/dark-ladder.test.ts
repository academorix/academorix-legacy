import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  computeTheme,
  contrastRatio,
  toOklch,
  VENDORED_PRESETS,
  type TokenMap,
} from "../src";
import { defs, randomInput, rng } from "../src/testing/fixtures";

/*
 * The ladder gate (cbc6fc6270:docs/plans/console-revamp-2026-11-13.md 14.4; R1-21, Brand Definition 1.1).
 * In dark every surface level reads 1.1:1 or more over the one below, a line 1.25:1 or more on its
 * surface, a field edge 3:1 or more, for the baseline, every preset and a sample of academies.
 * Night (`background`) is not lifted; the surfaces on it are. An academy's tint or a preset may
 * colour the ladder but must not flatten it (enforceDarkLadder, src/core/derive.ts).
 */

const MIN_STEP = 1.1;
const MIN_LINE = 1.25;
const MIN_EDGE = 3;

const l = (t: TokenMap, n: keyof TokenMap) => toOklch(t[n]);
/** Contrast of the lighter over the darker, whichever way round they come. */
const over = (t: TokenMap, upper: keyof TokenMap, lower: keyof TokenMap) =>
  contrastRatio(l(t, upper), l(t, lower));

const r = rng(2026);
const themes: { name: string; dark: TokenMap }[] = [
  { name: "baseline", dark: baselineTokens("dark") },
  { name: "baseline (computed)", dark: computeTheme(null, null, defs).dark },
  ...VENDORED_PRESETS.map((p) => ({
    name: `preset ${p.id}`,
    dark: computeTheme(null, { mode: "system", preset: p.id, textSize: "md" }, defs).dark,
  })),
  // Strong, chromatic primaries: the tint is clamped, so none may flatten the ladder.
  ...["#1d4ed8", "#e11d48", "#16a34a", "#f59e0b", "#7c3aed", "#0f172a", "#ffffff"].map((c) => ({
    name: `academy ${c}`,
    dark: computeTheme({ ...randomInput(rng(5)), primary: c, accent: null }, null, defs).dark,
  })),
  ...Array.from({ length: 16 }, (_, i) => ({
    name: `academy #${i}`,
    dark: computeTheme(randomInput(r), null, defs).dark,
  })),
  // A preset on top of a branded academy.
  {
    name: "academy + preset indigo",
    dark: computeTheme(
      { ...randomInput(rng(9)), primary: "#e11d48" },
      { mode: "dark", preset: "indigo", textSize: "md" },
      defs,
    ).dark,
  },
];

describe("dark ladder gate (R1-21)", () => {
  describe.each(themes)("$name", ({ dark: t }) => {
    it("each surface level is at least 1.1:1 over the one below", () => {
      expect(over(t, "surface", "background"), "surface over background").toBeGreaterThanOrEqual(
        MIN_STEP,
      );
      expect(
        over(t, "surface-secondary", "surface"),
        "secondary over surface",
      ).toBeGreaterThanOrEqual(MIN_STEP);
      expect(
        over(t, "surface-tertiary", "surface-secondary"),
        "tertiary over secondary",
      ).toBeGreaterThanOrEqual(MIN_STEP);
      expect(over(t, "overlay", "background"), "overlay over background").toBeGreaterThanOrEqual(
        MIN_STEP,
      );
      expect(over(t, "overlay", "surface"), "overlay over the card").toBeGreaterThan(1);
    });

    it("a line is at least 1.25:1 on its surface, and the separator sits under the border", () => {
      for (const surface of ["surface", "surface-secondary", "overlay"] as const)
        expect(over(t, "border", surface), `border on ${surface}`).toBeGreaterThanOrEqual(MIN_LINE);
      expect(over(t, "separator", "surface"), "separator on surface").toBeGreaterThanOrEqual(1.1);
      expect(l(t, "border").l).toBeGreaterThan(l(t, "separator").l);
    });

    it("default stays above the tertiary surface", () => {
      expect(l(t, "default").l).toBeGreaterThan(l(t, "surface-tertiary").l);
    });

    it("the field edge is at least 3:1 on the page and on the surface", () => {
      expect(over(t, "field-border", "background")).toBeGreaterThanOrEqual(MIN_EDGE);
      expect(over(t, "field-border", "surface")).toBeGreaterThanOrEqual(MIN_EDGE);
    });
  });

  it("the baseline carries the approved numbers (Night kept, six surfaces lifted)", () => {
    const t = baselineTokens("dark");
    const lightness = (n: keyof TokenMap) => Number(l(t, n).l.toFixed(3));
    expect(lightness("background")).toBe(0.145);
    expect(lightness("surface")).toBe(0.215);
    expect(lightness("surface-secondary")).toBe(0.255);
    expect(lightness("surface-tertiary")).toBe(0.295);
    expect(lightness("overlay")).toBe(0.235);
    expect(lightness("border")).toBe(0.39);
    expect(lightness("separator")).toBe(0.3);
  });
});
