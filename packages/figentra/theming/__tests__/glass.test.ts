import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  BRAND_PRIMITIVES,
  GLASS,
  GLASS_TEXT_TOKENS,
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
 * The glass of the floating tier (apps/academorix/docs/src/internal/standards/ui.md 5e "Glass, on the floating tier only"; mockup
 * system, owner 28 Nov 2026). Held here:
 *
 *   1. THE TOKENS. Both theme files carry every `--glass-*` variable in both modes, with the values
 *      the rule writes (light 72 % of the live ground, 20 px, 1.6; dark 88 % Night, 24 px, 1.5).
 *   2. THE UTILITY. `glass` is written once, in assets/css/roles.css, with its fallbacks: opaque without
 *      `backdrop-filter` and under reduced transparency, opaque with the `--border` edge under more
 *      contrast, and `is-floating` adding the one overlay shadow. Uniwind gets the same name.
 *   3. TEXT ON GLASS. Every text colour a glass part draws reads at 4.5:1 over the lightest and darkest
 *      content that can pass under a bar (white, black, Ink, Volt) and over the page's ground and card:
 *      the foreground on its own, and muted, danger and link through `--glass-muted`, `--glass-danger`
 *      and `--glass-link`, which the utility puts in place of `--muted`, `--danger` and `--link`. The
 *      page's own muted, danger and link do not over black in light (3.4, 2.8 and 2.8:1), which is why
 *      the glass has its own. The glass parts in the apps draw no other text colour (held by a scan).
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const theme = read("../assets/css/theme.css");
const native = read("../assets/css/native.css");
const roles = read("../assets/css/roles.css");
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
    expect(light).toContain(
      "  --glass-danger: color-mix(in oklab, var(--danger) 60%, var(--foreground));",
    );
    expect(light).toContain(
      "  --glass-link: color-mix(in oklab, var(--link) 60%, var(--foreground));",
    );
    expect(dark).toContain("  --glass-muted: var(--muted);");
    expect(dark).toContain("  --glass-danger: var(--danger);");
    expect(dark).toContain("  --glass-link: var(--link);");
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

  it("puts the glass's text colours in place of --muted, --danger and --link for everything inside it", () => {
    expect(web).toMatch(
      /^@utility glass \{\n  --muted: var\(--glass-muted\);\n  --danger: var\(--glass-danger\);\n  --link: var\(--glass-link\);\n/,
    );
    for (const k of GLASS_TEXT_TOKENS) {
      expect(web, k).toContain(`  --${k}: var(--glass-${k});`);
      expect(GLASS_VARIABLE_NAMES, k).toContain(`glass-${k}`);
    }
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

/** The baseline token behind a text colour on glass: the foreground, or the glass's own mix of a token. */
function onGlass(mode: ColorMode, token: "foreground" | (typeof GLASS_TEXT_TOKENS)[number]) {
  const t = baselineTokens(mode);
  if (token === "foreground") return toOklch(t.foreground);
  const share = GLASS[mode].text[token];
  return mixOklab(toOklch(t[token]), share, toOklch(t.foreground), 100 - share);
}

/** Every text colour drawn on glass. */
const ON_GLASS = ["foreground", ...GLASS_TEXT_TOKENS] as const;

describe("text on glass", () => {
  const unders = (mode: ColorMode) => {
    const t = baselineTokens(mode);
    return [
      ["white", "oklch(1 0 0)"],
      ["black", "oklch(0 0 0)"],
      ["Ink", BRAND_PRIMITIVES.ink],
      ["Volt", BRAND_PRIMITIVES.volt],
      ["ground", t.background],
      ["surface", t.surface],
    ] as const;
  };

  const cases = MODES.flatMap((mode) => ON_GLASS.map((token) => [mode, token] as const));

  it.each(cases)(
    "%s: %s text on glass reads at 4.5:1 over any content under the bar",
    (mode, token) => {
      const fg = onGlass(mode, token);
      for (const [name, under] of unders(mode))
        expect(
          contrastRatio(fg, barOver(mode, under)),
          `${token} over ${name}`,
        ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("the page's own muted, danger and link would not hold over black in light: the glass needs its own", () => {
    const t = baselineTokens("light");
    for (const k of GLASS_TEXT_TOKENS) {
      expect(contrastRatio(toOklch(t[k]), barOver("light", "oklch(0 0 0)")), k).toBeLessThan(4.5);
      expect(GLASS.light.text[k], k).toBeLessThan(100);
      expect(GLASS.dark.text[k], k).toBe(100);
    }
  });

  it("native.css writes the same text colours on glass for the baseline", () => {
    for (const mode of MODES)
      for (const k of GLASS_TEXT_TOKENS)
        expect(nativeBlocks()[mode], `${mode} ${k}`).toContain(
          `--color-glass-${k}: ${GLASS[mode].text[k] === 100 ? baselineTokens(mode)[k] : formatOklch(onGlass(mode, k))};`,
        );
  });
});

/*
 * The glass parts in the apps draw no text colour the test above does not hold. A file that writes the
 * `glass` class (or `@apply glass`) may use the foreground, muted, danger and link, and a `*-foreground`
 * token, which is text on its own solid fill (`bg-accent text-accent-foreground`), never on the glass.
 */
describe("the text colours glass parts draw", () => {
  const repo = fileURLToPath(new URL("../../../../", import.meta.url));
  const ROOTS = [
    "apps/academorix/console/src",
    "apps/academorix/ops/src",
    "apps/oversight/oversight/src",
  ];
  /** A string literal that holds the class `glass`, or a stylesheet's `@apply glass`. */
  const WRITES_GLASS = /["'`](?:[^"'`\n]*\s)?glass(?:\s[^"'`\n]*)?["'`]|@apply glass\b/;
  const TEXT_COLOUR =
    /(?<![\w-])(?:[\w-]+:)*text-(muted|danger|link|mark|accent|success|warning|warning-text|focus|brand-mark|keyline|segment-foreground|[a-z]+(?:-[a-z]+)*-foreground)(?:\/\d+)?(?![\w-])/g;

  function* files(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) yield* files(p);
      else if (/\.(tsx|css)$/.test(name) && !/\.(test|spec)\./.test(name)) yield p;
    }
  }

  const glassFiles = ROOTS.flatMap((r) => [...files(join(repo, r))]).filter((p) =>
    WRITES_GLASS.test(readFileSync(p, "utf8")),
  );

  it("finds the glass parts (the shells' bars and popovers, the command bar, Studio's tools)", () => {
    expect(glassFiles.length).toBeGreaterThanOrEqual(10);
  });

  it("each draws only the text colours held on glass", () => {
    const allowed = new Set<string>(ON_GLASS);
    const stray = glassFiles.flatMap((p) =>
      [...readFileSync(p, "utf8").matchAll(TEXT_COLOUR)]
        .map((m) => m[1] ?? "")
        .filter((token) => !allowed.has(token) && !token.endsWith("-foreground"))
        .map((token) => `${p.slice(repo.length)}: text-${token}`),
    );
    expect(stray).toEqual([]);
  });
});
