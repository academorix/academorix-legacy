import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  computeTheme,
  contrastRatio,
  FIELD_LOOK,
  FIELD_LOOK_FILL,
  toOklch,
  VENDORED_PRESETS,
  type ColorMode,
} from "../src";
import { defs, randomInput, rng } from "./fixtures";

/*
 * WCAG 1.4.11 for the one field look (docs/plans/radius-and-field-unification.md 2.1, 3.5; moved
 * here from apps/console/scripts/dark-field-borders.test.mjs). In the console and Ops every field
 * has a 1 px edge (css/roles.css); the edge must hold 3:1 against the page and against the fill, in
 * both modes, on the baseline, on every preset and on branded academies. The fill in play is the
 * roles file's (no inline value) and, for a branded academy or a preset, the computed one the
 * runtime writes inline; both are checked.
 */

const MIN = 3;
const MODES: readonly ColorMode[] = ["light", "dark"];
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const roles = readFileSync(at("../css/roles.css"), "utf8");

/** The `--field-background` the roles file sets for a mode. */
function rolesFill(mode: ColorMode): string {
  const selector =
    mode === "light" ? ':root,\n.light,\n[data-theme="light"]' : '.dark,\n[data-theme="dark"]';
  const block = roles.slice(roles.indexOf(`${selector} {`));
  return /--field-background:\s*([^;]+);/.exec(block)![1]!;
}

describe("roles.css: the one field", () => {
  it("every field has a 1 px edge, in both themes", () => {
    expect(FIELD_LOOK["field-border-width"]).toBe("1px");
    expect(roles).toContain("--field-border-width: 1px;");
  });

  it("the fill is the card's own: white in light, the dark surface in dark", () => {
    for (const mode of MODES) {
      expect(rolesFill(mode)).toBe(FIELD_LOOK_FILL[mode]);
      expect(toOklch(rolesFill(mode)).l).toBeCloseTo(toOklch(baselineTokens(mode).surface).l, 6);
    }
  });

  it("css/theme.css keeps the edge at 0 px for the landing and the app", () => {
    const theme = readFileSync(at("../css/theme.css"), "utf8");
    expect(theme).toContain("--field-border-width: 0px;");
    expect(theme).not.toContain("--field-border-width: 1px;");
    expect(theme).not.toContain("--field-radius: var(--radius)");
  });
});

describe("the edge is visible (3:1 on the page and on the fill)", () => {
  const r = rng(91);
  const themes = [
    { name: "baseline", out: computeTheme(null, null, defs) },
    ...VENDORED_PRESETS.map((p) => ({
      name: `preset ${p.id}`,
      out: computeTheme(null, { mode: "system", preset: p.id, textSize: "md" }, defs),
    })),
    {
      name: "brand colour only",
      out: computeTheme({ ...randomInput(rng(3)), primary: "#1d4ed8", accent: null }, null, defs),
    },
    ...Array.from({ length: 16 }, (_, i) => ({
      name: `academy #${i}`,
      out: computeTheme(randomInput(r), null, defs),
    })),
  ];

  for (const { name, out } of themes)
    for (const mode of MODES)
      it(`${name} · ${mode}`, () => {
        const t = out[mode];
        const page = toOklch(t.background);
        const fills = [toOklch(rolesFill(mode)), toOklch(t["field-background"])];
        for (const n of ["field-border", "field-border-hover", "field-border-focus"] as const) {
          const edge = toOklch(t[n]);
          expect(edge.alpha, `${n} is a real colour`).toBe(1);
          expect(contrastRatio(edge, page), `${n} on the page`).toBeGreaterThanOrEqual(MIN);
          for (const fill of fills)
            expect(contrastRatio(edge, fill, page), `${n} on the fill`).toBeGreaterThanOrEqual(MIN);
        }
        // The edge on focus is the focus colour that came out, the one on hover the foreground.
        expect(t["field-border-focus"]).toBe(t.focus);
        expect(t["field-border-hover"]).toBe(t.foreground);
      });

  it("an academy keeps its own hue on the edge (it is not reset to grey)", () => {
    const out = computeTheme(
      { ...randomInput(rng(3)), primary: "#1d4ed8", accent: null },
      null,
      defs,
    );
    for (const mode of MODES) {
      const base = toOklch(baselineTokens(mode)["field-border"]);
      const edge = toOklch(out[mode]["field-border"]);
      expect(edge.l).toBeCloseTo(base.l, 1);
      expect(Math.abs(edge.h - base.h)).toBeGreaterThan(5);
    }
  });
});
