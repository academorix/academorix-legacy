import { describe, expect, it } from "vitest";

import {
  accentGateFindings,
  baselineTokens,
  computeTheme,
  contrastRatio,
  EMPTY_TENANT_THEME,
  toOklch,
  type ColorMode,
  type TenantThemeInput,
  type TokenMap,
  type TokenName,
} from "../src";
import { defs } from "../src/testing/fixtures";

/*
 * CN-1a (the lead's ruling of 19 Nov 2026, theming-1): a stripe reads the readable accent, `mark`,
 * never the key's ledge colour `keyline`. The dark keyline is a deep green made to edge a Volt key
 * (3.78:1 on Night): as a stripe it reads as a dim line beside the accent it stands for, and in dark
 * the baseline mark is the accent itself. A stripe is a UI mark (WCAG 1.4.11), so `mark` must reach
 * 3:1 on every ground a stripe sits on (the page and a card), in both modes, for the baseline and for
 * every academy colour the gate lets through. The keyline stays the key's ledge and the filled
 * count's edge. (The current page in a navigation list is not a stripe at all: it takes the selected
 * look, ui.md "Selected / current".)
 */

const MODES: readonly ColorMode[] = ["light", "dark"];
/** The grounds a stripe is drawn on: the page and a card (the branding samples sit on a card). */
const GROUNDS: readonly TokenName[] = ["background", "surface"];

/** The ratio of one token of the set on another (both taken from the same mode's set). */
const ratio = (t: TokenMap, fg: TokenName, bg: TokenName) =>
  contrastRatio(toOklch(t[fg]), toOklch(t[bg]));

/** Gate-passing academies on a coarse oklch grid: a main colour alone, and a main plus a second colour. */
function academies(): TenantThemeInput[] {
  const out: TenantThemeInput[] = [];
  const grid: string[] = [];
  for (let h = 0; h < 360; h += 30)
    for (const l of [0.25, 0.4, 0.55, 0.7, 0.85])
      for (const c of [0.05, 0.15, 0.25]) grid.push(`oklch(${l} ${c} ${h})`);
  for (const primary of grid) {
    const alone = { ...EMPTY_TENANT_THEME, primary };
    if (accentGateFindings(alone).length === 0) out.push(alone);
  }
  for (const accent of grid) {
    const pair = { ...EMPTY_TENANT_THEME, primary: "oklch(0.45 0.15 260)", accent };
    if (accentGateFindings(pair).length === 0) out.push(pair);
  }
  return out;
}

describe("CN-1a: a stripe reads mark, never keyline", () => {
  for (const mode of MODES)
    it(`${mode}: the baseline mark reaches 3:1 on the page and on a card`, () => {
      const t = baselineTokens(mode);
      for (const g of GROUNDS)
        expect(ratio(t, "mark", g), `mark on ${g}`).toBeGreaterThanOrEqual(3);
    });

  it("dark: the baseline mark is the accent itself (Volt), stronger than the keyline it replaces", () => {
    const t = baselineTokens("dark");
    expect(t.mark).toBe(t.accent);
    expect(ratio(t, "mark", "background")).toBeGreaterThan(ratio(t, "keyline", "background"));
  });

  const sample = academies();
  it("the sweep covers a real spread of academies, with and without a second colour", () => {
    expect(sample.length).toBeGreaterThan(60);
    expect(sample.some((a) => a.accent)).toBe(true);
    expect(sample.some((a) => !a.accent)).toBe(true);
  });

  for (const mode of MODES)
    it(`${mode}: every academy's mark reaches 3:1 on the page and on a card`, () => {
      for (const input of sample) {
        const t = computeTheme(input, null, defs)[mode];
        for (const g of GROUNDS)
          expect(
            ratio(t, "mark", g),
            `${input.primary} / ${input.accent ?? "-"} mark on ${g}`,
          ).toBeGreaterThanOrEqual(3);
      }
    });
});
