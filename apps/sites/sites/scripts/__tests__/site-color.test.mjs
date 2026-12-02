/** Readable link and button colours from any brand colour (src/functions/color.function.ts). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  GROUNDS,
  V3_GROUNDS,
  brandColors,
  contrast,
  parseColor,
  readableOn,
  readableOnV3,
  textOn,
  textOnFill,
  toHex,
  v3Colors,
  v3Grounds,
  worstOnV3,
} from "../../src/functions/color.function.ts";

const rgb = (hex) => parseColor(hex);
const worst = (hex, mode) => Math.min(...GROUNDS[mode].map((g) => contrast(rgb(hex), rgb(g))));

const DARK_RED = "#B4232A"; // the crimson seen in the preview
const DARK_BLUE = "#1E3A8A";
const LIGHT_YELLOW = "#FDE047";

test("contrast follows WCAG", () => {
  assert.equal(Math.round(contrast(rgb("#000000"), rgb("#ffffff"))), 21);
  assert.equal(contrast(rgb("#777777"), rgb("#777777")), 1);
  assert.ok(Math.abs(contrast(rgb("#767676"), rgb("#ffffff")) - 4.54) < 0.02);
});

test("a dark red brand is lightened for the dark scheme until links read at 4.5:1", () => {
  assert.ok(worst(DARK_RED, "dark") < 4.5, "the raw crimson fails on the dark grounds");
  const c = brandColors(DARK_RED);
  assert.ok(worst(c.accentDark, "dark") >= 4.5, c.accentDark);
  // Still a red: the hue is kept, only the lightness moved.
  const [r, g, b] = rgb(c.accentDark);
  assert.ok(r > g && r > b);
  // On white it already reads: the light-mode link is the brand itself.
  assert.equal(c.linkLight, DARK_RED.toLowerCase());
  assert.equal(c.onBrand, "#ffffff");
});

test("a dark blue brand is lightened for the dark scheme", () => {
  assert.ok(worst(DARK_BLUE, "dark") < 4.5);
  const c = brandColors(DARK_BLUE);
  assert.ok(worst(c.accentDark, "dark") >= 4.5, c.accentDark);
  const [r, g, b] = rgb(c.accentDark);
  assert.ok(b > r && b > g);
  assert.equal(c.linkLight, DARK_BLUE.toLowerCase());
});

test("a light yellow brand stays as it is on dark, is darkened on light, and gets dark button text", () => {
  const c = brandColors(LIGHT_YELLOW);
  assert.equal(c.accentDark, LIGHT_YELLOW.toLowerCase());
  assert.ok(worst(LIGHT_YELLOW, "light") < 4.5, "the raw yellow fails on white");
  assert.ok(worst(c.linkLight, "light") >= 4.5, c.linkLight);
  // White text on yellow is unreadable: buttons use ink.
  assert.equal(c.onBrand, "#14161a");
  assert.equal(c.onAccentDark, "#14161a");
  assert.ok(contrast(rgb(c.onBrand), rgb(LIGHT_YELLOW)) >= 4.5);
});

test("button text always reads on its fill, in both schemes", () => {
  for (const brand of [
    DARK_RED,
    DARK_BLUE,
    LIGHT_YELLOW,
    "#2563eb",
    "#000000",
    "#ffffff",
    "#808080",
  ]) {
    const c = brandColors(brand);
    assert.ok(contrast(rgb(c.onAccentDark), rgb(c.accentDark)) >= 4.5, `${brand} dark button`);
    assert.ok(worst(c.accentDark, "dark") >= 4.5, `${brand} dark link`);
    assert.ok(worst(c.linkLight, "light") >= 4.5, `${brand} light link`);
    assert.ok(contrast(textOn(rgb(brand)), rgb(brand)) >= 3, `${brand} light button`);
  }
});

test("an already readable colour is never changed", () => {
  assert.equal(toHex(readableOn(rgb("#ffffff"), "dark")), "#ffffff");
  assert.equal(toHex(readableOn(rgb("#000000"), "light")), "#000000");
});

test("hex and oklch() brand colours are read; anything else is not", () => {
  assert.deepEqual([...parseColor("#fff")], [255, 255, 255]);
  assert.deepEqual([...parseColor("#B4232A")], [180, 35, 42]);
  assert.deepEqual([...parseColor("#B4232Aff")], [180, 35, 42]);
  // oklch(0.628 0.258 29.23) is sRGB red.
  const red = parseColor("oklch(0.628 0.258 29.23)");
  assert.ok(red[0] >= 250 && red[1] <= 12 && red[2] <= 12, String(red));
  assert.deepEqual([...parseColor("oklch(100% 0 0)")], [255, 255, 255]);
  for (const bad of ["red", "", null, "url(https://x)", "#12", "rgb(1,2,3)"])
    assert.equal(parseColor(bad), null, String(bad));
  assert.equal(brandColors("not a colour"), null);
});

test("the layout sets the derived colours and the stylesheet uses them", () => {
  const layout = readFileSync(
    new URL("../../src/app/[locale]/layout.tsx", import.meta.url),
    "utf8",
  );
  assert.match(layout, /brandColors\(/);
  for (const v of ["--link-light", "--accent-dark", "--on-brand", "--on-accent-dark"])
    assert.ok(layout.includes(`"${v}"`), v);
  const css = readFileSync(new URL("../../src/styles/site.css", import.meta.url), "utf8");
  assert.match(css, /--accent: var\(--accent-dark\)/);
  assert.match(css, /--link: var\(--link-light\)/);
  assert.match(css, /\na \{\n  color: var\(--link\);/);
  // The defaults in the stylesheet (no academy colour) meet the same rule.
  const def = brandColors("#2563eb");
  assert.ok(css.includes(`--link-light: ${def.linkLight};`), def.linkLight);
  assert.ok(css.includes(`--accent-dark: ${def.accentDark};`), def.accentDark);
});

// --- the revamped site: every ground a link can sit on (raised and brand-tinted bands included) -------

test("the classic site keeps its own grounds; the revamped site has the band grounds too", () => {
  assert.deepEqual([...GROUNDS.light], ["#ffffff", "#f5f6f8"]);
  assert.deepEqual([...GROUNDS.dark], ["#0e1014", "#171a20"]);
  assert.equal(V3_GROUNDS.light.length, 4);
  assert.equal(V3_GROUNDS.dark.length, 5);
  // the brand-mixed grounds are added to the fixed ones
  assert.equal(v3Grounds(rgb("#2e8b4f"), "light", rgb("#1f7a3d")).length, 4 + 3);
  assert.equal(v3Grounds(rgb("#2e8b4f"), "dark", rgb("#45915e")).length, 5 + 3);
});

test("a link colour that read on the old grounds but not on the raised band is moved until it does", () => {
  // Elite's green: #1f7a3d on the green-tinted raised band was 4.42:1, its dark link 4.31:1 (w4 axe A1)
  const brand = rgb("#2e8b4f");
  const light = readableOnV3(brand, "light");
  const dark = readableOnV3(brand, "dark");
  assert.ok(worstOnV3(light, brand, "light") >= 4.5, toHex(light));
  assert.ok(worstOnV3(dark, brand, "dark") >= 4.5, toHex(dark));
  // the tinted band's own colour, as the stylesheet mixes it, is among the grounds
  const grounds = v3Grounds(brand, "light", light).map(toHex);
  assert.equal(new Set(grounds).size, grounds.length);
});

test("every brand colour gives AA link text on every revamped ground, in both modes, and AA fill text", () => {
  const steps = [0, 32, 64, 96, 128, 160, 192, 224, 255];
  const fails = [];
  for (const r of steps)
    for (const g of steps)
      for (const b of steps) {
        const hex = toHex([r, g, b]);
        const brand = rgb(hex);
        const c = v3Colors(hex);
        if (worstOnV3(rgb(c.linkLight), brand, "light") < 4.5) fails.push(`${hex} light link`);
        if (worstOnV3(rgb(c.accentDark), brand, "dark") < 4.5) fails.push(`${hex} dark link`);
        if (contrast(textOnFill(brand), brand) < 4.5) fails.push(`${hex} fill text`);
        if (contrast(rgb(c.onAccentDark), rgb(c.accentDark)) < 4.5)
          fails.push(`${hex} dark fill text`);
      }
  assert.deepEqual(fails, []);
});

test("an already readable brand colour is kept, and fill text stays ink or white where one reads", () => {
  assert.equal(toHex(readableOnV3(rgb("#ffffff"), "dark")), "#ffffff");
  assert.equal(toHex(readableOnV3(rgb("#000000"), "light")), "#000000");
  assert.equal(v3Colors("#FDE047").onBrand, "#14161a");
  assert.equal(v3Colors("#1E3A8A").onBrand, "#ffffff");
  // near #777 neither white nor ink reads: the text is black, never a tint
  assert.equal(v3Colors("#777777").onBrand, "#000000");
  for (const mid of ["#777777", "#808080", "#7a7a7a"])
    assert.ok(contrast(rgb(v3Colors(mid).onBrand), rgb(mid)) >= 4.5, mid);
  assert.equal(v3Colors("not a colour"), null);
});

test("the revamped theme takes its derived colours from the revamped grounds", () => {
  const theme = readFileSync(
    new URL("../../src/functions/site-theme.function.ts", import.meta.url),
    "utf8",
  );
  assert.match(theme, /const derived = v3Colors\(brand\);/);
});
