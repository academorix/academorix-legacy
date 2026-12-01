import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { baselineTokens, contrastRatio, toOklch, type TokenMap } from "../src";

/*
 * The surface ladder (owner request, lead approved, 19 Nov 2026; apps/academorix/help/src/internal/standards/ui.md "Surfaces").
 * Two things are held here:
 *
 *   1. THE STEP. The ground (`background`) and the surface the data sits on differ by a visible step
 *      in both modes, and the one fine edge reads on the surface. Measured on the baseline theme (the
 *      one the console, Ops and the landing draw), these are the floors; a theme change that lowers
 *      one fails here and must say why in ui.md first:
 *        light  ground oklch(0.985) -> surface oklch(1)      ΔL 0.015  contrast 1.04:1  edge 1.48:1
 *        dark   ground oklch(0.145) -> surface oklch(0.215)  ΔL 0.070  contrast 1.13:1  edge 1.83:1
 *      (the dark step also stays under the 1.1:1 ladder gate of `dark-ladder.test.ts`.) The light step
 *      is the quiet one: the edge carries it, which is why a surface ALWAYS has its edge.
 *   2. THE DEFAULTS. `assets/css/surfaces.css` makes Card and Table carry the ladder with no class on the
 *      screen: surface, one edge, no shadow, a muted small header with a hairline (no grey band), hairline
 *      rows, tinted hover and selected rows, and no third grey.
 */

const ratio = (t: TokenMap, a: keyof TokenMap, b: keyof TokenMap) =>
  contrastRatio(toOklch(t[a]), toOklch(t[b]));
const lightness = (t: TokenMap, n: keyof TokenMap) => toOklch(t[n]).l;

describe("the ground and the surface (measured)", () => {
  const light = baselineTokens("light");
  const dark = baselineTokens("dark");

  it("light: the surface is lighter than the ground by at least 0.015 in lightness, 1.04:1", () => {
    expect(lightness(light, "surface") - lightness(light, "background")).toBeGreaterThanOrEqual(
      0.0149,
    );
    expect(ratio(light, "surface", "background")).toBeGreaterThanOrEqual(1.04);
  });

  it("dark: the surface is lighter than the ground by at least 0.07, 1.13:1 (over the 1.1:1 gate)", () => {
    expect(lightness(dark, "surface") - lightness(dark, "background")).toBeGreaterThanOrEqual(0.07);
    expect(ratio(dark, "surface", "background")).toBeGreaterThanOrEqual(1.13);
  });

  it("the one fine edge reads on the surface in both modes (1.4:1 light, 1.8:1 dark)", () => {
    expect(ratio(light, "border", "surface")).toBeGreaterThanOrEqual(1.4);
    expect(ratio(dark, "border", "surface")).toBeGreaterThanOrEqual(1.8);
  });

  it("the hairline between rows is under the edge and still visible on the surface", () => {
    for (const t of [light, dark]) {
      expect(ratio(t, "separator", "surface")).toBeGreaterThanOrEqual(1.2);
      expect(ratio(t, "separator", "surface")).toBeLessThan(ratio(t, "border", "surface"));
    }
  });
});

describe("surfaces.css: Card and Table by default", () => {
  const css = readFileSync(new URL("../assets/css/surfaces.css", import.meta.url), "utf8");
  const rule = (selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    expect(at, `a rule for ${selector}`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };

  it("every card variant is the surface with one edge and no shadow (no secondary or tertiary grey)", () => {
    const card = rule(".card--tertiary");
    expect(card).toContain("background-color: var(--surface)");
    expect(card).toContain("border: 1px solid var(--border)");
    expect(card).toContain("box-shadow: none");
    expect(css).toContain(".card--secondary,");
  });

  it("a table root, whichever variant, is the surface with one edge and no shadow", () => {
    const root = rule(".table-root--secondary");
    expect(root).toContain("background-color: var(--surface)");
    expect(root).toContain("border: 1px solid var(--border)");
    expect(root).toContain("box-shadow: none");
    expect(css).toContain(".table-root--primary,");
  });

  it("the header is muted and small on the same surface, a hairline below, no band", () => {
    const header = rule(".table-root--secondary .table__header");
    expect(header).toContain("background-color: transparent");
    expect(header).toContain("border-block-end: 1px solid var(--separator)");
    const column = rule(".table-root--secondary .table__column");
    expect(column).toContain("background-color: transparent");
    expect(column).toContain("color: var(--muted)");
    expect(column).toContain("text-transform: uppercase");
  });

  it("rows are hairlines, and hover and selected are a tint of the surface, never grey", () => {
    expect(rule(".table__row")).toContain("border-block-end: 1px solid var(--separator)");
    expect(css).toMatch(/--surface-row-hover:[^;]*var\(--accent-soft\)[^;]*var\(--surface\)/);
    expect(css).toMatch(/--surface-row-selected:[^;]*var\(--accent-soft\)[^;]*var\(--surface\)/);
    expect(css).toContain("background-color: var(--surface-row-hover)");
    expect(css).toContain("background-color: var(--surface-row-selected)");
  });

  it("names no third grey: no surface-secondary, surface-tertiary or default as a background", () => {
    // Comments may say it; a declaration may not.
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toMatch(
      /background(-color)?:\s*var\(--(surface-secondary|surface-tertiary|default)\)/,
    );
  });
});
