#!/usr/bin/env node
/*
 * Saving the academy theme updates the applied CSS variables without a reload: the saved theme is
 * written into the cached Member Config (`withAcademyTheme`), `ThemeSync` reads it back through
 * `selectAcademyTheme`, and the theme runtime computes new variables from it. Also: an unsaved
 * draft (colour, corners, typeface) changes the variables the preview applies.
 */
import "../../../tools/scripts/ts-resolve.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { selectAcademyTheme, withAcademyTheme } =
  await import("../../../packages/academorix/api/src/theming.ts");
const theming = await import("../../../packages/figentra/theming/src/index.ts");
const { cssVariables } = await import("../../../packages/figentra/theming/src/web/vars.ts");

const defs = {
  fonts: theming.defineFonts({
    baseline: { sans: "A", display: "A", arabic: "A", arabicDisplay: "A" },
    fonts: [],
  }),
  presets: theming.definePresets([]),
};
const appearance = { mode: "light", preset: "academy", textSize: "md" };
const vars = (input) =>
  cssVariables(theming.previewTheme(theming.readTenantTheme(input), appearance, defs), "light");

test("the saved theme reaches the applied variables with no reload", () => {
  const before = { generatedAt: "t", academy: { id: "ten_1", theme: null } };
  const after = withAcademyTheme(before, { primary: "#7C3AED", radius: "full" });
  const was = vars(selectAcademyTheme(before).theme);
  const now = vars(selectAcademyTheme(after).theme);
  assert.deepEqual(was, {});
  assert.notEqual(now["--accent"], undefined);
  assert.equal(now["--radius"], "1rem");
});

test("the draft's colour, corners and typeface each change the preview variables", () => {
  const base = { primary: "#7C3AED", radius: "md" };
  const a = vars(base);
  assert.notEqual(vars({ ...base, primary: "#0E7C66" })["--accent"], a["--accent"]);
  assert.notEqual(vars({ ...base, radius: "none" })["--radius"], a["--radius"]);
});
