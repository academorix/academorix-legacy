#!/usr/bin/env node
/*
 * Saving the academy theme updates the applied CSS variables without a reload: the saved theme is
 * written into the cached Member Config (`withAcademyTheme`), `ThemeSync` reads it back through
 * `selectAcademyTheme`, and the theme runtime computes new variables from it. Also: an unsaved
 * draft's colour changes the variables the preview applies. The corner step no longer does: the
 * console and Ops draw corners by role from css/roles.css and the runtime never writes `--radius`
 * or `--field-radius` (R1-01; the stored step stays for the academy's public website).
 */
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { selectAcademyTheme, withAcademyTheme } =
  await import("../../../../../packages/academorix/api/src/core/platform/theming.ts");
const theming = await import("../../../../../packages/figentra/theming/src/index.ts");
const { cssVariables } =
  await import("../../../../../packages/figentra/theming/src/core/web/vars.ts");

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
  assert.equal(now["--radius"], undefined);
  assert.equal(now["--field-radius"], undefined);
  // The edge is a real colour, so a branded academy's fields keep their edge.
  assert.notEqual(now["--field-border"], "oklch(0 0 0 / 0)");
});

test("the draft's colour changes the preview variables; its corner step changes none", () => {
  const base = { primary: "#7C3AED", radius: "md" };
  const a = vars(base);
  assert.notEqual(vars({ ...base, primary: "#0E7C66" })["--accent"], a["--accent"]);
  assert.deepEqual(vars({ ...base, radius: "none" }), a);
  assert.deepEqual(vars({ ...base, radius: "full" }), a);
});
