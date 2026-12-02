import { describe, expect, it } from "vitest";

import {
  accentGateFindings,
  baselineTokens,
  computeTheme,
  contrastRatio,
  EMPTY_TENANT_THEME,
  ROW_SELECTED_FLOOR,
  ROW_STATES,
  rowSelectedColour,
  rowSelectedMix,
  toOklch,
  type ColorMode,
} from "../src";
import { cssVariables, MANAGED_VARS } from "../src/core/web";
import { defs } from "../src/testing/fixtures";

/*
 * CN-1d (the lead's ruling of 19 Nov 2026): the per-academy selected row uses a reduced mix. At the
 * baseline's 28 percent a dark academy accent left muted text at 3.60:1 on the light card; the mix
 * now drops to the largest share that keeps body and muted text at 4.5:1, never below the floor.
 */

const MODES: readonly ColorMode[] = ["light", "dark"];

/** Every gate-passing primary on a coarse oklch grid (the same sweep that found the 3.60:1). */
function academies(): string[] {
  const out: string[] = [];
  for (let h = 0; h < 360; h += 20)
    for (const l of [0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.9])
      for (const c of [0.05, 0.15, 0.25]) {
        const primary = `oklch(${l} ${c} ${h})`;
        if (accentGateFindings({ ...EMPTY_TENANT_THEME, primary }).length === 0) out.push(primary);
      }
  return out;
}

describe("CN-1d: the per-academy selected-row colour", () => {
  it("the baseline keeps its stylesheet mix in both modes", () => {
    for (const mode of MODES)
      expect(rowSelectedMix(baselineTokens(mode), mode)).toBe(ROW_STATES[mode].selected);
  });

  it("a deep academy accent is reduced, and its text reads at 4.5:1 again", () => {
    const out = computeTheme(
      { ...EMPTY_TENANT_THEME, primary: "oklch(0.25 0.25 350)" },
      null,
      defs,
    );
    const pct = rowSelectedMix(out.light, "light");
    expect(pct).toBeLessThan(ROW_STATES.light.selected);
    expect(pct).toBeGreaterThan(ROW_SELECTED_FLOOR);
    const row = toOklch(rowSelectedColour(out.light, "light"));
    expect(contrastRatio(toOklch(out.light.muted), row)).toBeGreaterThanOrEqual(4.5);
  });

  const sample = academies();
  it("the sweep covers a real spread of academies", () => {
    expect(sample.length).toBeGreaterThan(50);
  });

  for (const mode of MODES)
    it(`${mode}: body and muted text read at 4.5:1 on every academy's selected row`, () => {
      for (const primary of sample) {
        const t = computeTheme({ ...EMPTY_TENANT_THEME, primary }, null, defs)[mode];
        const row = toOklch(rowSelectedColour(t, mode));
        const surface = toOklch(t.surface);
        expect(contrastRatio(toOklch(t.foreground), row), primary).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(toOklch(t.muted), row), primary).toBeGreaterThanOrEqual(4.5);
        // Still a visible tint of the card, never the card itself.
        expect(Math.abs(row.l - surface.l) + Math.abs(row.c - surface.c), primary).toBeGreaterThan(
          0.01,
        );
      }
    });

  it("the run time writes the reduced colour for an academy and cleans it for the baseline", () => {
    const out = computeTheme(
      { ...EMPTY_TENANT_THEME, primary: "oklch(0.25 0.25 350)" },
      null,
      defs,
    );
    for (const mode of MODES)
      expect(cssVariables(out, mode)["--surface-selected"]).toBe(
        rowSelectedColour(out[mode], mode),
      );
    expect(MANAGED_VARS).toContain("--surface-selected");
    expect(
      cssVariables(computeTheme(null, null, defs), "light")["--surface-selected"],
    ).toBeUndefined();
  });
});
