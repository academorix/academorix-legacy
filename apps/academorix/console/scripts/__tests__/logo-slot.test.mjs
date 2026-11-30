#!/usr/bin/env node
/* #16: logo slot suggestion and the per-mode logo + contrasting tile. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { logoForMode } from "../../../../../packages/figentra/theming/src/core/logo.ts";
import { slotForPixels } from "../../src/functions/logo-slot.function.ts";

const px = (...rgba) => Uint8ClampedArray.from(rgba);

test("a white mark belongs on dark backgrounds, a dark one on light", () => {
  assert.equal(slotForPixels(px(255, 255, 255, 255, 250, 250, 250, 255)), "dark");
  assert.equal(slotForPixels(px(20, 20, 20, 255, 42, 15, 15, 255)), "light");
});

test("transparent pixels are ignored", () => {
  assert.equal(slotForPixels(px(0, 0, 0, 0, 255, 255, 255, 255)), "dark");
  assert.equal(slotForPixels(px(255, 255, 255, 0)), null);
});

test("each mode uses its own logo; a lone logo gets the tile it was made for", () => {
  assert.deepEqual(logoForMode({ light: "L", dark: "D" }, "dark"), { logo: "D", tile: null });
  assert.deepEqual(logoForMode({ light: null, dark: "D" }, "light"), { logo: "D", tile: "dark" });
  assert.deepEqual(logoForMode({ light: "L", dark: null }, "dark"), { logo: "L", tile: "light" });
  assert.deepEqual(logoForMode({ light: null, dark: null }, "light"), { logo: null, tile: null });
});

test("a white mark vanishes on a light tile, a black one on a dark tile, a mid one on neither", async () => {
  const { logoReads, meanLuminance } = await import("../../src/functions/logo-slot.function.ts");
  assert.deepEqual(logoReads(meanLuminance(px(255, 255, 255, 255))), { light: false, dark: true });
  assert.deepEqual(logoReads(meanLuminance(px(10, 10, 10, 255))), { light: true, dark: false });
  assert.deepEqual(logoReads(meanLuminance(px(120, 120, 120, 255))), { light: true, dark: true });
  assert.equal(meanLuminance(px(255, 255, 255, 0)), null);
});
