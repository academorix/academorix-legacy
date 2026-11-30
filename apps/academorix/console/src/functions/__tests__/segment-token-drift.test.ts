import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

/*
 * THEME-S drift pin (ACA-1017, CTO decision 26 Nov): the segment token's single source is the brand package.
 * The chosen segment is the brand's accent-soft pair (`--accent-soft` / `--accent-soft-foreground` in
 * `@academorix/brand/tokens.css`); its one edge is the brand's field border (light as is; dark raised from
 * 0.56 to 0.58 lightness by the lead's ruling of 19 Nov so the edge clears 3:1 on its track, same chroma and hue).
 * The console reads `@academorix/theming/theme.css` (`--segment*`), the phone `@academorix/theming/native.css`
 * (`--color-segment*`, used by `apps/academorix/mobile/src/styles/global.css`). Both must carry the brand value in light and dark;
 * a change to one side alone fails here.
 */
const require = createRequire(import.meta.url);
const read = (specifier: string) => readFileSync(require.resolve(specifier), "utf8");

type Vars = Map<string, string>;

/** The declarations of the first flat block that starts at `opener` (up to its first closing brace). */
function block(css: string, opener: string): Vars {
  const start = css.indexOf(opener);
  assert.notEqual(start, -1, `missing block ${opener}`);
  const body = css.slice(start + opener.length, css.indexOf("}", start));
  const vars: Vars = new Map();
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
    vars.set(m[1]!, m[2]!.replace(/\s+/g, " ").trim());
  return vars;
}

/** Resolves `var(--x)` chains, looking in `own` first and then `fallback` (the light root under a dark scope). */
function resolve(name: string, own: Vars, fallback: Vars = new Map(), depth = 0): string {
  const raw = own.get(name) ?? fallback.get(name);
  assert.ok(raw, `token ${name} is not defined`);
  const ref = /^var\((--[\w-]+)\)$/.exec(raw);
  if (!ref) return raw;
  assert.ok(depth < 10, `token ${name} loops`);
  return resolve(ref[1]!, own, fallback, depth + 1);
}

/** oklch(L C H) → numbers, so 0.95 and 0.9500 compare equal (native.css carries full precision elsewhere). */
function oklch(value: string): [number, number, number] {
  const m = /^oklch\(\s*([\d.]+)%?\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  assert.ok(m, `not a plain oklch colour: ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function sameColour(actual: string, expected: string, label: string) {
  const a = oklch(actual);
  const e = oklch(expected);
  for (let i = 0; i < 3; i++)
    assert.ok(
      Math.abs(a[i]! - e[i]!) < 0.0005,
      `${label}: ${actual} drifted from the brand's ${expected}`,
    );
}

const brandCss = read("@academorix/brand/tokens.css");
const brand = {
  light: block(brandCss, '[data-theme="light"] {'),
  dark: block(brandCss, '[data-theme="dark"] {'),
};
const consoleCss = read("@academorix/theming/theme.css");
const consoleTheme = {
  light: block(consoleCss, '[data-theme="light"] {'),
  dark: block(consoleCss, '[data-theme="dark"] {'),
};
const nativeCss = read("@academorix/theming/native.css");
const mobileTheme = {
  light: block(nativeCss, "@variant light {"),
  dark: block(nativeCss, "@variant dark {"),
};

const brandValue = (mode: "light" | "dark", name: string) =>
  mode === "light" ? resolve(name, brand.light) : resolve(name, brand.dark, brand.light);

for (const mode of ["light", "dark"] as const) {
  test(`${mode}: the console's segment is the brand's accent-soft pair`, () => {
    sameColour(
      resolve("--segment", consoleTheme[mode]),
      brandValue(mode, "--accent-soft"),
      "console --segment",
    );
    sameColour(
      resolve("--segment-foreground", consoleTheme[mode]),
      brandValue(mode, "--accent-soft-foreground"),
      "console --segment-foreground",
    );
  });

  test(`${mode}: the phone's segment is the brand's accent-soft pair`, () => {
    sameColour(
      resolve("--color-segment", mobileTheme[mode]),
      brandValue(mode, "--accent-soft"),
      "mobile --color-segment",
    );
    sameColour(
      resolve("--color-segment-foreground", mobileTheme[mode]),
      brandValue(mode, "--accent-soft-foreground"),
      "mobile --color-segment-foreground",
    );
  });

  test(`${mode}: the console and the phone draw the same segment edge`, () => {
    sameColour(
      resolve("--color-segment-edge", mobileTheme[mode]),
      resolve("--segment-edge", consoleTheme[mode]),
      "mobile --color-segment-edge vs console --segment-edge",
    );
  });
}

test("light: the segment edge is the brand's field border", () => {
  sameColour(
    resolve("--segment-edge", consoleTheme.light),
    brandValue("light", "--field-border"),
    "console --segment-edge",
  );
});

test("dark: the segment edge is the brand's field border raised to 0.58 (THEME-S, 3:1 on the track)", () => {
  const [l, c, h] = oklch(resolve("--segment-edge", consoleTheme.dark));
  const [bl, bc, bh] = oklch(brandValue("dark", "--field-border"));
  assert.ok(
    Math.abs(c - bc) < 0.0005 && Math.abs(h - bh) < 0.0005,
    "dark edge left the brand's field-border hue",
  );
  assert.ok(Math.abs(l - 0.58) < 0.0005, `dark edge lightness ${l} is not the ruled 0.58`);
  assert.ok(l >= bl, "dark edge fell below the brand's field border");
});
