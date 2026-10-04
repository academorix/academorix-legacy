/*
 * Regenerate the Theming Package's generated sources:
 *   src/core/baseline.generated.ts   ← @academorix/brand/tokens.css + native.css
 *   src/presets/generated/<id>.json  ← vendor/heroui/theme-presets.css
 * Run: pnpm --filter @academorix/theming build:tokens
 * The drift tests (test/baseline.drift.test.ts, test/presets.drift.test.ts) fail when stale.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { baselineFromCss, renderBaselineModule } from "../src/build/baseline-source";
import { presetsFromCss, renderPresetJson } from "../src/build/presets-source";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), "utf8");

const baseline = baselineFromCss(read("../../brand/tokens.css"), read("../../brand/native.css"));
writeFileSync(at("../src/core/baseline.generated.ts"), renderBaselineModule(baseline));

for (const p of presetsFromCss(read("../vendor/heroui/theme-presets.css")))
  writeFileSync(at(`../src/presets/generated/${p.id}.json`), renderPresetJson(p));

console.warn("theming: baseline + presets regenerated");
