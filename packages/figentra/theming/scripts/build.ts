/*
 * Regenerate the Theming Package's generated sources:
 *   assets/css/theme.css                    ← src/core/semantic.ts (web: console + landing)
 *   assets/css/native.css                   ← src/core/semantic.ts (mobile: Uniwind + HeroUI Native)
 *   assets/css/roles.css                    ← src/core/semantic.ts + src/core/build/radius-role-map.plugin.ts (console + Ops)
 *   src/core/presets/generated/<id>.json  ← assets/vendor/heroui/theme-presets.css
 * Run: pnpm --filter @academorix/theming build:tokens
 * The drift tests (test/semantic.drift.test.ts, test/vendored.test.ts) fail when stale.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  ACADEMORIX_CONSOLE_FONT_STACKS,
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";

import { defineFonts } from "../src/core/fonts";
import { presetsFromCss, renderPresetJson } from "../src/core/build/presets-source.plugin";
import {
  renderNativeThemeCss,
  renderWebRolesFile,
  renderWebThemeCss,
} from "../src/core/build/theme-css.plugin";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), "utf8");

mkdirSync(at("../assets/css"), { recursive: true });
writeFileSync(at("../assets/css/theme.css"), renderWebThemeCss());
writeFileSync(at("../assets/css/native.css"), renderNativeThemeCss());
// The vetted academy fonts close roles.css: the run time names one on the root (R1-38c).
const fonts = defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS });
writeFileSync(
  at("../assets/css/roles.css"),
  renderWebRolesFile(fonts, ACADEMORIX_CONSOLE_FONT_STACKS),
);

for (const p of presetsFromCss(read("../assets/vendor/heroui/theme-presets.css")))
  writeFileSync(at(`../src/core/presets/generated/${p.id}.json`), renderPresetJson(p));

console.warn("theming: semantic theme css, roles css + presets regenerated");
