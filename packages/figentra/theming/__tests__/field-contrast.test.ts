import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  computeTheme,
  contrastRatio,
  FIELD_LOOK,
  toOklch,
  VENDORED_PRESETS,
  type ColorMode,
} from "../src";
import { cssVariables, MANAGED_VARS } from "../src/core/web";
import { defs, randomInput, rng } from "../src/testing/fixtures";

/*
 * WCAG 1.4.11 for the one field look (cbc6fc6270:docs/plans/radius-and-field-unification.md 2.1, 3.5; moved
 * here from apps/academorix/console/scripts/dark-field-borders.test.mjs). In the console and Ops every field
 * has a 1 px edge (assets/css/roles.css); the edge must hold 3:1 against the page and against the fill, in
 * both modes, on the baseline, on every preset and on branded academies. The fill in play is the
 * card's own colour (roles.css: `--field-background: var(--surface)`; the run time never writes
 * `field-background`), so the edge is checked against the computed SURFACE of each theme. The
 * computed `field-background` (what the landing and the app fill with, at 0 px) is checked too.
 */

const MIN = 3;
const MODES: readonly ColorMode[] = ["light", "dark"];
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const roles = readFileSync(at("../assets/css/roles.css"), "utf8");

describe("roles.css: the one field", () => {
  it("every field has a 1 px edge, in both themes", () => {
    expect(FIELD_LOOK["field-border-width"]).toBe("1px");
    expect(roles).toContain("--field-border-width: 1px;");
  });

  it("the fill is the card's own colour, in both modes (white in light, the surface in dark)", () => {
    expect(FIELD_LOOK["field-background"]).toBe("var(--surface)");
    expect(roles).toContain("--field-background: var(--surface);");
    // One definition for both modes: no per-mode fill block that could drift from the surface.
    expect(roles.match(/--field-background:/g)).toHaveLength(1);
  });

  it("the run time never writes the fill, so an academy's own surface carries it", () => {
    const out = computeTheme({ ...randomInput(rng(3)), primary: "#1d4ed8" }, null, defs);
    for (const mode of MODES) {
      const v = cssVariables(out, mode);
      expect(v["--field-background"]).toBeUndefined();
      expect(v["--surface"]).toBe(out[mode].surface);
      for (const n of ["field-border", "field-border-hover", "field-border-focus"])
        expect(v[`--${n}`], n).toBeDefined();
    }
    expect(MANAGED_VARS).toContain("--field-background");
  });

  it("assets/css/theme.css and assets/css/native.css draw the same 1 px edge for the landing and the app (C4)", () => {
    for (const file of ["../assets/css/theme.css", "../assets/css/native.css"]) {
      const css = readFileSync(at(file), "utf8");
      expect(css, file).toContain("--field-border-width: 1px;");
      expect(css, file).not.toContain("--field-border-width: 0px;");
    }
    const theme = readFileSync(at("../assets/css/theme.css"), "utf8");
    expect(theme).not.toContain("--field-radius: var(--radius)");
  });
});

describe("the edge is visible (3:1 on the page and on the card it fills with)", () => {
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
        // The fill in the console and Ops is the surface; the computed fill is what 0 px edges sit on.
        const fills = [toOklch(t.surface), toOklch(t["field-background"])];
        for (const n of ["field-border", "field-border-hover", "field-border-focus"] as const) {
          const edge = toOklch(t[n]);
          expect(edge.alpha, `${n} is a real colour`).toBe(1);
          expect(contrastRatio(edge, page), `${n} on the page`).toBeGreaterThanOrEqual(MIN);
          for (const fill of fills)
            expect(contrastRatio(edge, fill, page), `${n} on the fill`).toBeGreaterThanOrEqual(MIN);
        }
        // Text and the ring hold on the surface the field is drawn with.
        for (const n of ["field-foreground", "field-placeholder"] as const)
          expect(contrastRatio(toOklch(t[n]), toOklch(t.surface), page), n).toBeGreaterThanOrEqual(
            4.5,
          );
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
