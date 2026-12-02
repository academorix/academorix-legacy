#!/usr/bin/env node
/**
 * Compares every journeys run of a `mobile-e2e` workflow run with its reviewed baselines (spec 050
 * task 9.1, ACA-364). Each run folder `<out>/<locale>/<udid>/` is matched to its device class
 * (`--phone` / `--tablet` udid), its journey screenshots are gathered into
 * `<out>/compare/<device>/<locale>/<theme>/`, and `compare-screenshots.mjs` checks them; diffs go
 * to `<out>/diffs/<device>/<locale>/<theme>/`.
 *
 *   node scripts/compare-screenshot-runs.mjs --out e2e-out --locales "en ar" \
 *     --phone <udid> [--tablet <udid>] [--theme light|dark] [--baselines <dir>] [--update]
 *
 * A device × locale × theme with no reviewed baselines yet is reported and skipped, so CI stays
 * green until a person records them. `--update` records the run as the baselines instead (a person
 * on a Mac reviewing the run; refused when CI is set, as in compare-screenshots.mjs). Exit 1 when a
 * comparison fails, 2 on bad arguments.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { planRuns } from "./functions/screenshot-runs.function.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const compareScript = fileURLToPath(new URL("./compare-screenshots.mjs", import.meta.url));
const LOCALES = ["en", "ar"];
const THEMES = ["light", "dark"];

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    locales: { type: "string", default: "en" },
    phone: { type: "string" },
    tablet: { type: "string" },
    theme: { type: "string", default: "light" },
    baselines: { type: "string", default: join(root, "__tests__/maestro/baselines") },
    update: { type: "boolean", default: false },
  },
});

/** @param {string} msg */
const fail = (msg) => {
  console.error(`compare-screenshot-runs: ${msg}`);
  process.exit(2);
};
/** @param {string} msg */
const notice = (msg) =>
  console.log(process.env.GITHUB_ACTIONS ? `::notice::${msg}` : `compare-screenshot-runs: ${msg}`);

if (!values.out) fail("--out is required");
const locales = (values.locales ?? "").split(/[\s,]+/).filter(Boolean);
if (locales.length === 0 || locales.some((l) => !LOCALES.includes(l)))
  fail(`--locales must be one or more of ${LOCALES.join(", ")}`);
if (!THEMES.includes(values.theme ?? "")) fail(`--theme must be one of ${THEMES.join(", ")}`);
if (!values.phone && !values.tablet)
  fail("pass --phone and/or --tablet with the run's simulator udid");
if (values.update && process.env.CI) fail("--update is for a person reviewing the run, never CI");

const out = values.out;
const theme = values.theme ?? "light";
const baselinesRoot = values.baselines ?? join(root, "__tests__/maestro/baselines");
let plan;
try {
  plan = planRuns({
    out,
    baselinesRoot,
    locales,
    theme,
    udids: { "phone-s": values.phone, "tablet-l": values.tablet },
  });
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}

let failed = 0;
for (const run of plan) {
  const label = `${run.device} ${run.locale} ${run.theme}`;
  if (run.shots.length === 0) {
    notice(`${label}: no journey screenshots in ${run.runDir}; nothing to compare`);
    continue;
  }
  if (!run.hasBaselines && !values.update) {
    notice(
      `${label}: no reviewed baselines yet (ACA-364); ${run.shots.length} screenshots not compared. ` +
        "A person records them on a Mac with --update (apps/academorix/mobile/__tests__/maestro/journeys/README.md).",
    );
    continue;
  }
  const staged = join(out, "compare", run.device, run.locale, run.theme);
  rmSync(staged, { recursive: true, force: true });
  mkdirSync(staged, { recursive: true });
  for (const shot of run.shots) copyFileSync(shot.path, join(staged, `${shot.name}.png`));
  const args = [
    compareScript,
    "--device",
    run.device,
    "--locale",
    run.locale,
    "--theme",
    run.theme,
    "--shots",
    staged,
    "--diffs",
    join(out, "diffs", run.device, run.locale, run.theme),
    "--baselines",
    baselinesRoot,
  ];
  if (values.update) args.push("--update");
  const r = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (r.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
