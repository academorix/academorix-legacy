/**
 * The press kit's brand guide states only what the brand files say (ACA-2340):
 *
 * - `src/functions/marketing/brand-palette.function.ts`: every OKLCH value is the token's own text in
 *   `@academorix/brand/tokens.css` (part 1), the converter turns it into the HEX the logo files use,
 *   and contrast is computed the WCAG way;
 * - `src/functions/marketing/brand-facts.function.ts`: the logo's minimum size and clear space are LOGO.md's, the lean
 *   is tokens.css's `--lean`, and every weight the type rows list is one `src/styles/fonts.css` ships.
 *
 * Run: `pnpm --filter @academorix/landing test` (through scripts/run-node-tests.mjs: TypeScript sources).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const {
  BRAND_OKLCH,
  BRAND_TOKEN,
  contrast,
  oklchToRgb,
  pairContrast,
  paletteEntry,
  parseOklch,
  rgbToHex,
} = await import("../../src/functions/marketing/brand-palette.function.ts");
const { LEAN_DEG, LOGO_RULES, TYPE_FACES } =
  await import("../../src/functions/marketing/brand-facts.function.ts");

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const tokens = read("../../../../../packages/academorix/brand/assets/css/tokens.css");
const part1 = tokens.slice(0, tokens.indexOf("── Part 2"));

test("each brand colour is the token's own OKLCH value in tokens.css", () => {
  for (const [key, value] of Object.entries(BRAND_OKLCH)) {
    const token = BRAND_TOKEN[key];
    const m = new RegExp(`^\\s*${token}:\\s*(oklch\\([^)]*\\));`, "m").exec(part1);
    assert.ok(m, `${token} is not in tokens.css part 1`);
    assert.equal(value, m[1], `${key}: tokens.css says ${m[1]}`);
  }
});

test("the converter: known points and the logo files' HEX", () => {
  assert.deepEqual(oklchToRgb("oklch(1 0 0)"), [255, 255, 255]);
  assert.deepEqual(oklchToRgb("oklch(0 0 0)"), [0, 0, 0]);
  assert.deepEqual(oklchToRgb("oklch(62.8% 0.2577 29.23)"), [255, 0, 0]);
  assert.deepEqual(parseOklch("oklch(50% 0.1 120deg)"), { l: 0.5, c: 0.1, h: 120 });
  assert.throws(() => parseOklch("#B5FF56"));
  assert.equal(rgbToHex([181, 255, 86]), "#B5FF56");
  // The symbol files carry the brand's volt and grass volt as fills: the page agrees with them.
  for (const [file, key] of [
    ["academorix-symbol-dark.svg", "volt"],
    ["academorix-symbol-light.svg", "grass-volt"],
  ]) {
    const fill = /fill="(#[0-9A-Fa-f]{6})"/.exec(read(`../../public/press/logos/${file}`))?.[1];
    assert.equal(paletteEntry(key).hex, fill?.toUpperCase(), `${file}`);
  }
  assert.equal(paletteEntry("night").hex, "#090B08");
  assert.equal(paletteEntry("volt").oklchText, "0.92 0.209 130");
});

test("contrast is WCAG's: black on white is 21:1, and the guide's verdicts hold", () => {
  assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255]) * 10) / 10, 21);
  assert.equal(contrast([10, 20, 30], [10, 20, 30]), 1);
  assert.equal(pairContrast("graphite", "volt").aa, true);
  assert.equal(pairContrast("volt", "night").aa, true);
  assert.equal(pairContrast("grass-volt", "paper").aa, true);
  // "Never use the lime for text on a white ground."
  assert.equal(pairContrast("volt", "paper").aa, false);
});

test("the logo rules and the lean are LOGO.md's and tokens.css's", () => {
  const logo = read("../../../../../packages/academorix/brand/assets/docs/logo.md");
  assert.match(logo, new RegExp(`no smaller than ${LOGO_RULES.minWidthPx}px wide`));
  assert.match(logo, new RegExp(`\\(${LOGO_RULES.minWidthMm}mm in print\\)`));
  assert.match(
    logo,
    new RegExp(`${LOGO_RULES.symbolX.num}/${LOGO_RULES.symbolX.den} of the A symbol's height`),
  );
  assert.match(logo, /one slash width around the name/);
  assert.match(tokens, new RegExp(`--lean:\\s*${LEAN_DEG}deg;`));
});

test("every weight a type row lists is one src/styles/fonts.css ships", () => {
  const fonts = read("../../src/styles/fonts.css");
  const ships = (pkg, w) => fonts.includes(`@fontsource/${pkg}/latin-${w}.css`);
  for (const w of TYPE_FACES.display.weights)
    assert.ok(ships("barlow-condensed", w.replace(" ", "-")), `Barlow Condensed ${w}`);
  for (const w of TYPE_FACES.sans.weights) assert.ok(ships("barlow", w), `Barlow ${w}`);
  for (const w of TYPE_FACES.endorse.weights) {
    const [pkg, weight] = w.startsWith("mono ") ? ["geist-mono", w.slice(5)] : ["geist", w];
    assert.ok(ships(pkg, weight), `${pkg} ${weight}`);
  }
  for (const face of Object.values(TYPE_FACES)) {
    assert.ok(face.families.length > 0 && face.licence, "a face with no family or licence");
    for (const link of face.links) assert.match(link, /^https:\/\/fonts\.google\.com\/specimen\//);
  }
});
