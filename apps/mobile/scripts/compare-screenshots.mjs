#!/usr/bin/env node
/**
 * Screenshot assertions (spec 050, task 9.1). Compares every PNG Maestro wrote under
 * `--shots` against `.maestro/baselines/<device>/<locale>/<theme>/<name>.png`, ignoring the
 * rectangles in `.maestro/baselines/masks.json`, and fails when more than 1 % of the unmasked
 * pixels differ. Diff images go to `--diffs` (uploaded as a CI artefact).
 *
 *   node scripts/compare-screenshots.mjs --device phone-s --locale en --theme light \
 *     [--shots .maestro/screenshots] [--diffs .maestro/diffs] [--update]
 *
 * `--update` copies the run over the baselines. It is for a human reviewing the run, never CI
 * (refused when CI is set). A screenshot with no baseline fails the check.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { compareImages, decodePng, encodePng, maskedAt } from "./lib/png-diff.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const DEVICES = ["phone-s", "tablet-l"];
const LOCALES = ["en", "ar"];
const THEMES = ["light", "dark"];
const LIMIT = 0.01;

const { values } = parseArgs({
  options: {
    device: { type: "string" },
    locale: { type: "string" },
    theme: { type: "string" },
    shots: { type: "string", default: join(root, ".maestro/screenshots") },
    diffs: { type: "string", default: join(root, ".maestro/diffs") },
    update: { type: "boolean", default: false },
  },
});

const fail = (msg) => {
  console.error(`compare-screenshots: ${msg}`);
  process.exit(2);
};
if (!DEVICES.includes(values.device)) fail(`--device must be one of ${DEVICES.join(", ")}`);
if (!LOCALES.includes(values.locale)) fail(`--locale must be one of ${LOCALES.join(", ")}`);
if (!THEMES.includes(values.theme)) fail(`--theme must be one of ${THEMES.join(", ")}`);
if (values.update && process.env.CI) fail("--update is for a human reviewing the run, never CI");
if (!existsSync(values.shots)) fail(`no screenshots at ${values.shots}`);

const baselines = join(root, ".maestro/baselines", values.device, values.locale, values.theme);
const masksFile = join(root, ".maestro/baselines/masks.json");
const masks = existsSync(masksFile) ? JSON.parse(readFileSync(masksFile, "utf8")) : {};
const shots = readdirSync(values.shots)
  .filter((f) => f.endsWith(".png"))
  .sort();
if (shots.length === 0) fail(`no PNGs in ${values.shots}`);

if (values.update) {
  mkdirSync(baselines, { recursive: true });
  for (const f of shots) copyFileSync(join(values.shots, f), join(baselines, f));
  console.log(
    `updated ${shots.length} baselines in ${baselines} — review the diff before committing`,
  );
  process.exit(0);
}

mkdirSync(values.diffs, { recursive: true });
let failed = 0;
for (const f of shots) {
  const name = basename(f, ".png");
  const base = join(baselines, f);
  if (!existsSync(base)) {
    console.error(`✗ ${name}: no baseline`);
    failed++;
    continue;
  }
  try {
    const actual = decodePng(readFileSync(join(values.shots, f)));
    const expected = decodePng(readFileSync(base));
    const r = compareImages(actual, expected, maskedAt(masks, name, actual.width, actual.height));
    const pct = (r.ratio * 100).toFixed(2);
    if (r.ratio > LIMIT) {
      writeFileSync(join(values.diffs, f), encodePng(r.image));
      console.error(`✗ ${name}: ${pct}% of unmasked pixels differ`);
      failed++;
    } else {
      console.log(`✓ ${name}: ${pct}%`);
    }
  } catch (e) {
    console.error(`✗ ${name}: ${e instanceof Error ? e.message : e}`);
    failed++;
  }
}
console.log(
  `${shots.length - failed}/${shots.length} match (${values.device} ${values.locale} ${values.theme})`,
);
process.exit(failed ? 1 : 0);
