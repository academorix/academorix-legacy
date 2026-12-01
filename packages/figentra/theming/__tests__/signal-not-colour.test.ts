import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  baselineTokens,
  computeTheme,
  contrastRatio,
  needsKeyline,
  PROGRAMME_MIN_RATIO,
  PROGRAMME_NAMES,
  PROGRAMMES,
  toOklch,
  VENDORED_PRESETS,
  type ColorMode,
  type TokenMap,
} from "../src";
import { defs, randomInput, rng } from "../src/testing/fixtures";

/*
 * R1-22: colour is never the only signal (apps/academorix/help/src/internal/standards/ui.md; plan 14.1). Three things in the
 * theme, each tested here: amber text (`warning-text`), the two looks of a count, and the keyline
 * on a programme tag whose colour is under 3:1 on its ground.
 */

const MODES: readonly ColorMode[] = ["light", "dark"];
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const roles = readFileSync(at("../assets/css/roles.css"), "utf8");
const theme = readFileSync(at("../assets/css/theme.css"), "utf8");
const brand = readFileSync(at("../../../academorix/brand/assets/css/tokens.css"), "utf8");

const ratio = (t: TokenMap, fg: keyof TokenMap, bg: keyof TokenMap) =>
  contrastRatio(toOklch(t[fg]), toOklch(t[bg]), toOklch(t.background));

describe("warning-text is a theme variable", () => {
  it("is in assets/css/theme.css in both modes and mapped once, in roles.css, as a utility", () => {
    expect(theme.match(/--warning-text: /g)).toHaveLength(2);
    expect(roles).toContain("--color-warning-text: var(--warning-text);");
  });

  it("is the deep amber in light and the warning colour in dark, as the console had it", () => {
    expect(baselineTokens("light")["warning-text"]).toBe(
      baselineTokens("light")["warning-soft-foreground"],
    );
    expect(toOklch(baselineTokens("dark")["warning-text"]).l).toBeCloseTo(
      toOklch(baselineTokens("dark").warning).l,
      6,
    );
  });

  const themes = [
    { name: "baseline", out: computeTheme(null, null, defs) },
    ...VENDORED_PRESETS.map((p) => ({
      name: `preset ${p.id}`,
      out: computeTheme(null, { mode: "system", preset: p.id, textSize: "md" }, defs),
    })),
    // An academy whose brand sits on amber: the warning colour moves, the text must follow.
    ...["#f59e0b", "#d97706", "#eab308", "#1d4ed8"].map((c) => ({
      name: `academy ${c}`,
      out: computeTheme({ ...randomInput(rng(4)), primary: c, accent: null }, null, defs),
    })),
  ];
  for (const { name, out } of themes)
    for (const mode of MODES)
      it(`${name} · ${mode}: 4.5:1 on the page and on every surface level`, () => {
        const t = out[mode];
        for (const bg of [
          "background",
          "surface",
          "surface-secondary",
          "surface-tertiary",
        ] as const)
          expect(ratio(t, "warning-text", bg), `on ${bg}`).toBeGreaterThanOrEqual(4.5);
      });
});

describe("the two looks of a count", () => {
  it("are written once, in the component layer, on a data attribute", () => {
    const layer = roles.slice(roles.indexOf("@layer components {"));
    expect(layer).toContain('[data-count="for-you"] {');
    expect(layer).toContain('[data-count="overdue"] {');
    expect(layer).toContain(".sidebar__menu-item .sidebar__menu-chip[data-count=");
  });

  it("for you is filled; overdue is an outline with no fill (not colour alone)", () => {
    const rule = (value: string) =>
      new RegExp(`\\[data-count="${value}"\\] \\{([^}]*)\\}`).exec(roles)![1]!;
    expect(rule("for-you")).toContain("background-color: var(--accent);");
    expect(rule("for-you")).toContain("color: var(--accent-foreground);");
    expect(rule("overdue")).toContain("background-color: transparent;");
    expect(rule("overdue")).toContain("border-color: var(--warning);");
    expect(rule("overdue")).toContain("color: var(--warning-text);");
  });

  for (const mode of MODES)
    it(`${mode}: the digits and the outline hold on the page and on the surfaces they sit on`, () => {
      const t = baselineTokens(mode);
      expect(ratio(t, "accent-foreground", "accent"), "for-you digits").toBeGreaterThanOrEqual(4.5);
      for (const bg of ["background", "surface", "surface-secondary"] as const) {
        expect(ratio(t, "warning-text", bg), `overdue digits on ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t, "warning", bg), `overdue outline on ${bg}`).toBeGreaterThanOrEqual(3);
      }
      // The filled count's edge: the keyline carries it where Volt alone has none (Paper).
      expect(ratio(t, "keyline", "background"), "keyline on the page").toBeGreaterThanOrEqual(3);
    });
});

describe("a programme tag under 3:1 takes a keyline", () => {
  it("the solids are the brand kit's own", () => {
    for (const p of PROGRAMME_NAMES)
      expect(brand, p).toContain(`--programme-${p}: ${PROGRAMMES[p]};`);
  });

  const tagBorder = (mode: ColorMode, p: string) => {
    const selector =
      mode === "light"
        ? ':root,\n.light,\n[data-theme="light"] {'
        : '.dark,\n[data-theme="dark"] {';
    // The second block with this selector holds the programme tag borders.
    const blocks = roles
      .split(selector)
      .slice(1)
      .map((b) => b.slice(0, b.indexOf("}")));
    const block = blocks.find((b) => b.includes(`--programme-${p}-tag-border`))!;
    return new RegExp(`--programme-${p}-tag-border: ([^;]+);`).exec(block)![1];
  };

  for (const mode of MODES)
    for (const p of PROGRAMME_NAMES)
      it(`${mode} · ${p}: passes 3:1 on the surface or carries the keyline`, () => {
        const t = baselineTokens(mode);
        const passes =
          contrastRatio(toOklch(PROGRAMMES[p]), toOklch(t.surface)) >= PROGRAMME_MIN_RATIO;
        const border = tagBorder(mode, p);
        expect(needsKeyline(p, mode)).toBe(!passes);
        // Under 3:1 carries the keyline (the foreground colour); a tag that passes carries none.
        expect(border).toBe(passes ? "transparent" : "var(--foreground)");
      });

  it("the console's tags: Academic, Combat and Elite in dark; Individual in light", () => {
    expect(PROGRAMME_NAMES.filter((p) => needsKeyline(p, "dark"))).toEqual([
      "academic",
      "combat",
      "elite",
    ]);
    expect(PROGRAMME_NAMES.filter((p) => needsKeyline(p, "light"))).toEqual(["individual"]);
  });

  it("every programme has its rule in the component layer, an inset line that moves nothing", () => {
    for (const p of PROGRAMME_NAMES)
      expect(roles).toContain(
        `[data-programme-tag="${p}"] {\n    box-shadow: inset 0 0 0 1px var(--programme-${p}-tag-border);`,
      );
  });
});
