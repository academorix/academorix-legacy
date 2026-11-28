import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  BRAND_PRIMITIVES,
  GLASS,
  GLASS_VARIABLE_NAMES,
  baselineTokens,
  composite,
  contrastRatio,
  formatOklch,
  mixOklab,
  toOklch,
  type ColorMode,
} from "../src";

/*
 * The glass of the floating tier (docs/standards/ui.md 5e "Glass, on the floating tier only"; mockup
 * system, owner 28 Nov 2026). Held here:
 *
 *   1. THE TOKENS. Both theme files carry the six `--glass-*` variables in both modes, with the values
 *      the rule writes (light 72 % of the live ground, 20 px, 1.6; dark 88 % Night, 24 px, 1.5).
 *   2. THE UTILITY. `glass` is written once, in css/roles.css, with its fallbacks: opaque without
 *      `backdrop-filter` and under reduced transparency, opaque with the `--border` edge under more
 *      contrast, and `is-floating` adding the one overlay shadow. Uniwind gets the same name.
 *   3. TEXT ON GLASS. The foreground and muted text (`--glass-muted`, which the utility puts in place of
 *      `--muted`) read at 4.5:1 over the lightest and darkest content that can pass under a bar: white,
 *      black, Ink and Volt. The page's own muted does not over black in light (3.4:1), which is why
 *      `--glass-muted` exists.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const theme = read("../css/theme.css");
const native = read("../css/native.css");
const roles = read("../css/roles.css");
const MODES: readonly ColorMode[] = ["light", "dark"];

const webBlocks = (): Record<ColorMode, string> => {
  const [light = "", dark = ""] = theme.split(/\n\.dark,/);
  return { light, dark };
};
const nativeBlocks = (): Record<ColorMode, string> => {
  const [light = "", dark = ""] = native.split("@variant dark");
  return { light, dark };
};

/** The body of `@utility glass { … }` in a stylesheet (braces balanced), or "" when it is missing. */
function utilityBody(css: string): string {
  const at = css.indexOf("@utility glass {");
  if (at < 0) return "";
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  return "";
}

/** A bar of the glass ground at its mix, laid over `under`. */
function barOver(mode: ColorMode, under: string) {
  const g = GLASS[mode];
  const ground = toOklch(
    g.ground === "night" ? BRAND_PRIMITIVES.night : baselineTokens(mode).background,
  );
  return composite(mixOklab(ground, g.mix, "transparent", 100 - g.mix), toOklch(under));
}

describe("the glass tokens (both theme files, both modes)", () => {
  it.each(MODES)("%s: theme.css and native.css declare every --glass-* variable", (mode) => {
    const web = webBlocks()[mode];
    const nat = nativeBlocks()[mode];
    for (const name of GLASS_VARIABLE_NAMES) {
      expect(web, `web --${name}`).toMatch(new RegExp(`^  --${name}: `, "m"));
      expect(nat, `native --${name}`).toMatch(new RegExp(`^\\s+--${name}: `, "m"));
    }
  });

  it("the web values are the rule's values", () => {
    const { light, dark } = webBlocks();
    expect(light).toContain("  --glass-ground: var(--background);");
    expect(light).toContain("  --glass-mix: 72%;");
    expect(light).toContain("  --glass-blur: 20px;");
    expect(light).toContain("  --glass-saturate: 1.6;");
    expect(light).toContain(
      `  --glass-hi: color-mix(in oklab, ${BRAND_PRIMITIVES.chalk} 70%, transparent);`,
    );
    expect(light).toContain("  --glass-edge: var(--separator);");
    expect(light).toContain(
      "  --glass-muted: color-mix(in oklab, var(--muted) 70%, var(--foreground));",
    );
    expect(dark).toContain("  --glass-muted: var(--muted);");
    expect(dark).toContain(`  --glass-ground: ${BRAND_PRIMITIVES.night};`);
    expect(dark).toContain("  --glass-mix: 88%;");
    expect(dark).toContain("  --glass-blur: 24px;");
    expect(dark).toContain("  --glass-saturate: 1.5;");
    expect(dark).toContain(
      `  --glass-hi: color-mix(in oklab, ${BRAND_PRIMITIVES.chalk} 5%, transparent);`,
    );
    expect(dark).toContain(
      `  --glass-edge: color-mix(in oklab, ${BRAND_PRIMITIVES.chalk} 8%, ${BRAND_PRIMITIVES.night});`,
    );
  });
});

describe("the one glass utility", () => {
  const web = utilityBody(roles);

  it("is written once on the web, in roles.css, and theme.css draws none", () => {
    expect(roles.split("@utility glass {")).toHaveLength(2);
    expect(theme).not.toContain("@utility");
    expect(theme).not.toContain("backdrop-filter");
  });

  it("draws the recipe from the tokens, unprefixed", () => {
    expect(web).toContain(
      "background-color: color-mix(in oklab, var(--glass-ground) var(--glass-mix), transparent);",
    );
    expect(web).toContain(
      "backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));",
    );
    expect(web).toContain("box-shadow: inset 0 1px 0 var(--glass-hi);");
    expect(web).toContain("border-color: var(--glass-edge);");
    expect(web).not.toContain("-webkit-backdrop-filter");
  });

  it("puts the glass's muted text in place of --muted for everything inside it", () => {
    expect(web).toMatch(/^@utility glass \{\n  --muted: var\(--glass-muted\);\n/);
  });

  it("is-floating adds the one overlay shadow; a bar has none", () => {
    expect(web).toMatch(
      /&\.is-floating \{\s+box-shadow:\s+inset 0 1px 0 var\(--glass-hi\),\s+var\(--overlay-shadow\);/,
    );
    expect(web.split("--overlay-shadow")).toHaveLength(2);
  });

  it("falls back to the opaque ground, and to the field edge under more contrast", () => {
    expect(web).toMatch(
      /@supports not \(backdrop-filter: blur\(1px\)\) \{\s+background-color: var\(--glass-ground\);/,
    );
    expect(web).toMatch(
      /@media \(prefers-reduced-transparency: reduce\) \{\s+background-color: var\(--glass-ground\);\s+backdrop-filter: none;/,
    );
    expect(web).toMatch(
      /@media \(prefers-contrast: more\) \{\s+background-color: var\(--glass-ground\);\s+backdrop-filter: none;\s+border-color: var\(--border\);/,
    );
  });

  it("Uniwind gets the same name: the opaque ground and edge (GlassSurface draws the blur)", () => {
    const nat = utilityBody(native);
    expect(nat).toContain("background-color: var(--glass-ground);");
    expect(nat).toContain("border-color: var(--glass-edge);");
    expect(nat).not.toContain("backdrop-filter");
  });
});

describe("text on glass", () => {
  const extremes = ["oklch(1 0 0)", "oklch(0 0 0)", BRAND_PRIMITIVES.ink, BRAND_PRIMITIVES.volt];

  it.each(MODES)("%s: the foreground reads at 4.5:1 over any content under the bar", (mode) => {
    const fg = toOklch(baselineTokens(mode).foreground);
    for (const under of extremes)
      expect(contrastRatio(fg, barOver(mode, under)), under).toBeGreaterThanOrEqual(4.5);
  });

  /** `--glass-muted` for the baseline: the recipe's share of `muted`, the rest `foreground`. */
  const glassMuted = (mode: ColorMode) => {
    const t = baselineTokens(mode);
    const share = GLASS[mode].muted;
    return mixOklab(toOklch(t.muted), share, toOklch(t.foreground), 100 - share);
  };

  it.each(MODES)(
    "%s: muted text on glass reads at 4.5:1 over any content under the bar",
    (mode) => {
      const t = baselineTokens(mode);
      for (const under of [...extremes, t.background, t.surface])
        expect(contrastRatio(glassMuted(mode), barOver(mode, under)), under).toBeGreaterThanOrEqual(
          4.5,
        );
    },
  );

  it("the page's own muted would not hold over black in light: --glass-muted is needed there", () => {
    const t = baselineTokens("light");
    expect(contrastRatio(toOklch(t.muted), barOver("light", "oklch(0 0 0)"))).toBeLessThan(4.5);
    expect(GLASS.light.muted).toBeLessThan(100);
    expect(GLASS.dark.muted).toBe(100);
  });

  it("native.css writes the same muted text on glass for the baseline", () => {
    for (const mode of MODES)
      expect(nativeBlocks()[mode]).toContain(
        `--color-glass-muted: ${GLASS[mode].muted === 100 ? baselineTokens(mode).muted : formatOklch(glassMuted(mode))};`,
      );
  });
});
