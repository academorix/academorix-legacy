import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { baselineTokens, contrastRatio, toOklch, type ColorMode, type Oklch } from "../src";

/*
 * WCAG 1.4.11 for the key edges of assets/css/controls.css (c-lists/console-revamp-theme-layer.md item
 * 30c, `field-contrast.test.ts` pattern). The edge values are read from controls.css itself, so a
 * changed mix fails here: `var(--token)` or `color-mix(in oklab, var(--token) N%, oklch(0 0 0))`.
 *   --key-edge         the main action's edge: 3:1 on the page, on the card and on its own face
 *   --key-edge-danger  a red key's edge: the key's boundary (its edge or its red face, whichever is
 *                      stronger) holds 3:1 on the card; the dark edge alone is about 2:1, so it is
 *                      the red face that carries it there
 * `--lit-edge` (a selected choice's ring) is not a key edge: since the owner test round of 27 Nov it is
 * an accent tint a little stronger than its fill (ui.md "Selected / current"), and the weight carries
 * the choice too; test/selected-ring.test.ts holds it.
 */

const MIN = 3;
// The C look is one file split in two (controls.css, then controls-rows.css): read as one.
const css = ["../assets/css/controls.css", "../assets/css/controls-rows.css"]
  .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
  .join("\n");

/** The `--name: value;` lines of the first block whose selector list starts with `head`. */
function block(head: string): Record<string, string> {
  const at = css.indexOf(head);
  expect(at, head).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries(
    [...body.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
  );
}

const BLOCKS: Record<ColorMode, Record<string, string>> = {
  light: block(":root,\n.light"),
  dark: block(".dark,\n[data-theme"),
};

/** Resolves a controls.css edge value against the baseline tokens of the mode. */
function resolve(value: string, t: Record<string, string>): Oklch {
  const plain = /^var\(--([a-z-]+)\)$/.exec(value);
  if (plain) return toOklch(t[plain[1]!]!);
  const mix = /^color-mix\(in oklab, var\(--([a-z-]+)\) (\d+)%, oklch\(0 0 0\)\)$/.exec(value);
  expect(mix, `an edge this gate can read: ${value}`).not.toBeNull();
  const c = toOklch(t[mix![1]!]!);
  // Mixing with black in oklab scales L, a and b alike: in oklch the lightness and chroma scale.
  const p = Number(mix![2]) / 100;
  return { ...c, l: c.l * p, c: c.c * p };
}

describe("controls.css key edges hold 3:1", () => {
  for (const mode of ["light", "dark"] as const)
    it(`${mode} mode`, () => {
      const t = baselineTokens(mode) as Record<string, string>;
      const v = BLOCKS[mode];
      const page = toOklch(t.background!);
      const card = toOklch(t.surface!);

      const key = resolve(v["key-edge"]!, t);
      expect(contrastRatio(key, page), "key edge on the page").toBeGreaterThanOrEqual(MIN);
      expect(contrastRatio(key, card), "key edge on the card").toBeGreaterThanOrEqual(MIN);
      expect(contrastRatio(key, toOklch(t.accent!)), "key edge on its face").toBeGreaterThanOrEqual(
        MIN,
      );

      const danger = resolve(v["key-edge-danger"]!, t);
      const boundary = Math.max(
        contrastRatio(danger, card),
        contrastRatio(toOklch(t.danger!), card),
      );
      expect(boundary, "a red key's boundary on the card").toBeGreaterThanOrEqual(MIN);
    });
});
