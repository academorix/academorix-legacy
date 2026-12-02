/**
 * Plans the screenshot comparison of one Maestro journeys run (spec 050 task 9.1, ACA-364).
 *
 * The `mobile-e2e` workflow writes each journeys run to `<out>/<locale>/<udid>/` (Maestro's
 * `--test-output-dir`). This module finds the journey screenshots in each run folder, says which
 * device class and baseline folder (`.maestro/baselines/<device>/<locale>/<theme>`) the run belongs
 * to, and whether reviewed baselines exist for it yet. `scripts/compare-screenshot-runs.mjs` turns
 * the plan into `compare-screenshots.mjs` calls.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { baselineDir } from "./baseline-dir.function.mjs";

/** The device classes spec 050 records baselines for, in run order. */
export const DEVICE_CLASSES = ["phone-s", "tablet-l"];

/** Maestro's own captures (failure and debug screenshots) are not journey steps. */
const MAESTRO_OWN = /^screenshot-/;
/** A journey step screenshot: `takeScreenshot: j1-01-home` writes `j1-01-home.png`. */
const STEP_SHOT = /^[a-z0-9][a-z0-9-]*\.png$/;

/**
 * Every journey screenshot under `dir`, found at any depth (Maestro versions differ in where
 * `takeScreenshot` lands inside `--test-output-dir`).
 *
 * @param {string} dir a run folder
 * @returns {{ name: string, path: string }[]} sorted by name; empty when `dir` does not exist
 * @throws when two files share a name, since only one of them could be compared
 */
export function collectShots(dir) {
  if (!existsSync(dir)) return [];
  /** @type {Map<string, string>} */
  const found = new Map();
  /** @param {string} at */
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (STEP_SHOT.test(entry.name) && !MAESTRO_OWN.test(entry.name)) {
        const name = entry.name.slice(0, -".png".length);
        const other = found.get(name);
        if (other) throw new Error(`two screenshots named ${name}: ${other} and ${path}`);
        found.set(name, path);
      }
    }
  };
  walk(dir);
  return [...found.entries()]
    .map(([name, path]) => ({ name, path }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Whether a baseline folder holds at least one reviewed PNG.
 *
 * @param {string} dir a baseline folder
 * @returns {boolean}
 */
export function hasBaselines(dir) {
  return existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(".png"));
}

/**
 * @typedef {object} RunPlan
 * @property {string} device device class (`phone-s` | `tablet-l`)
 * @property {string} locale `en` | `ar`
 * @property {string} theme `light` | `dark`
 * @property {string} runDir where Maestro wrote the run
 * @property {{ name: string, path: string }[]} shots the run's journey screenshots
 * @property {string} baselines the baseline folder for this device, locale and theme
 * @property {boolean} hasBaselines whether reviewed baselines exist there yet
 */

/**
 * One entry per locale × device that has a simulator, in that order.
 *
 * @param {{ out: string, baselinesRoot: string, locales: string[], theme: string,
 *   udids: Record<string, string | undefined> }} input `udids` maps a device class to the
 *   simulator the run used; a class with no udid was not run and is left out
 * @returns {RunPlan[]}
 */
export function planRuns({ out, baselinesRoot, locales, theme, udids }) {
  /** @type {RunPlan[]} */
  const plan = [];
  for (const locale of locales) {
    for (const device of DEVICE_CLASSES) {
      const udid = udids[device];
      if (!udid) continue;
      const runDir = join(out, locale, udid);
      const baselines = baselineDir(baselinesRoot, { device, locale, theme });
      plan.push({
        device,
        locale,
        theme,
        runDir,
        shots: collectShots(runDir),
        baselines,
        hasBaselines: hasBaselines(baselines),
      });
    }
  }
  return plan;
}
