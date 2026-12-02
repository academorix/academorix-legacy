/*
 * The white-label colour picker's swatches (src/components/land/sections/white-label/try-colour.tsx).
 * The library's colour swatch picker reads hex, the programme tokens in the brand package are
 * oklch: each swatch is its token converted to sRGB. This test reads both from source and holds
 * every swatch within one step per channel of its token, so a token change cannot leave the
 * picker showing an old colour.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { parseColor } from "react-aria-components";

import { loadFunction } from "../functions/hook-harness.function.mjs";

const SOURCE = readFileSync(
  new URL("../../src/components/land/sections/white-label/try-colour.tsx", import.meta.url),
  "utf8",
);
const TOKENS = readFileSync(
  new URL("../../../../../packages/academorix/brand/assets/css/tokens.css", import.meta.url),
  "utf8",
);

function oklchToRgb(L, C, hue) {
  const a = C * Math.cos((hue * Math.PI) / 180);
  const b = C * Math.sin((hue * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((x) => {
    const c = Math.max(0, Math.min(1, x));
    return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
  });
}

const block = SOURCE.match(/const SWATCH[^{]*\{([^}]*)\}/);

describe("try your colour swatches", () => {
  it("lists the six programme colours", () => {
    assert.ok(block, "SWATCH map not found");
    const keys = [...block[1].matchAll(/(\w+):\s*"#[0-9a-f]{6}"/g)].map((m) => m[1]);
    assert.deepEqual(keys.sort(), ["academic", "aquatic", "combat", "elite", "individual", "team"]);
  });

  for (const [, key, hex] of block ? [...block[1].matchAll(/(\w+):\s*"(#[0-9a-f]{6})"/g)] : []) {
    it(`${key} is its programme token in sRGB`, () => {
      const t = TOKENS.match(
        new RegExp(`--programme-${key}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`),
      );
      assert.ok(t, `--programme-${key} not found`);
      const want = oklchToRgb(Number(t[1]), Number(t[2]), Number(t[3]));
      const got = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) <= 1, `${key} channel ${i}`);
    });
  }

  it("the picker's own colour for every swatch maps back to that swatch's key", () => {
    const swatch = Object.fromEntries(
      [...block[1].matchAll(/(\w+):\s*"(#[0-9a-f]{6})"/g)].map((m) => [m[1], m[2]]),
    );
    const swatchKey = loadFunction(
      "src/components/land/sections/white-label/try-colour.tsx",
      "swatchKey",
      {
        SWATCH: swatch,
        parseSwatch: parseColor,
      },
    );
    const colours = Object.keys(swatch).map((key) => ({ key }));
    for (const [key, hex] of Object.entries(swatch)) {
      // What the picker hands to onChange: the real react-stately colour (hex printed in capitals).
      const picked = parseColor(hex);
      assert.equal(picked.toString("hex"), hex.toUpperCase());
      assert.equal(swatchKey(picked, colours), key);
    }
  });

  it("the old lower-case comparison would never match (the bug this test pins)", () => {
    const hex = "#019f68";
    assert.notEqual(parseColor(hex).toString("hex"), hex);
  });
});
