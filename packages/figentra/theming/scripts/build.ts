/*
 * Regenerate the Theming Package's generated sources:
 *   css/theme.css                    ← src/core/semantic.ts (web: console + landing)
 *   css/native.css                   ← src/core/semantic.ts (mobile: Uniwind + HeroUI Native)
 *   css/roles.css                    ← src/core/semantic.ts + src/build/radius-role-map.ts (console + Ops)
 *   src/presets/generated/<id>.json  ← vendor/heroui/theme-presets.css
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

import { defineFonts } from "../src/fonts";
import { presetsFromCss, renderPresetJson } from "../src/build/presets-source";
import {
  renderNativeThemeCss,
  renderWebRolesFile,
  renderWebThemeCss,
} from "../src/build/theme-css";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), "utf8");

mkdirSync(at("../css"), { recursive: true });
writeFileSync(at("../css/theme.css"), renderWebThemeCss());
writeFileSync(at("../css/native.css"), renderNativeThemeCss());
// The vetted academy fonts close roles.css: the run time names one on the root (R1-38c).
const fonts = defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS });
writeFileSync(at("../css/roles.css"), renderWebRolesFile(fonts, ACADEMORIX_CONSOLE_FONT_STACKS));

for (const p of presetsFromCss(read("../vendor/heroui/theme-presets.css")))
  writeFileSync(at(`../src/presets/generated/${p.id}.json`), renderPresetJson(p));

console.warn("theming: semantic theme css, roles css + presets regenerated");
