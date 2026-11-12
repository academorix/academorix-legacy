/** Readable link and button colours from any brand colour (lib/color.ts). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  GROUNDS,
  brandColors,
  contrast,
  parseColor,
  readableOn,
  textOn,
  toHex,
} from "../lib/color.ts";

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
  const layout = readFileSync(new URL("../app/[locale]/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /brandColors\(/);
  for (const v of ["--link-light", "--accent-dark", "--on-brand", "--on-accent-dark"])
    assert.ok(layout.includes(`"${v}"`), v);
  const css = readFileSync(new URL("../styles/site.css", import.meta.url), "utf8");
  assert.match(css, /--accent: var\(--accent-dark\)/);
  assert.match(css, /--link: var\(--link-light\)/);
  assert.match(css, /\na \{\n  color: var\(--link\);/);
  // The defaults in the stylesheet (no academy colour) meet the same rule.
  const def = brandColors("#2563eb");
  assert.ok(css.includes(`--link-light: ${def.linkLight};`), def.linkLight);
  assert.ok(css.includes(`--accent-dark: ${def.accentDark};`), def.accentDark);
});
