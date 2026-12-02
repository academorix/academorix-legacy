#!/usr/bin/env node
/*
 * Console screenshots for the Help Centre, taken by script from the demo world, never by hand
 * (docs plan section 8, ACA-2688). The app's are scripts/app-shots.mjs.
 *
 *   pnpm --filter @academorix/docs screenshots:plan [id …]       check the catalogue, list the runs (no browser)
 *   box-secrets -- pnpm --filter @academorix/docs screenshots [id …] [--lang en] [--mode dark]
 *
 * The capture runs on the Mac lane (box agents have no browser). It needs the console preview
 * (CONSOLE_URL, default http://localhost:3200, `pnpm --filter @academorix/console preview`) with the
 * API on :4900 holding the demo seed (apps/academorix/docs/src/internal/standards/demo-accounts.md,
 * `bash packages/academorix/cli/src/core/scripts/deploy/seed-env.sh local`), the preview password in
 * PREVIEW_DEMO_PASSWORD (handed in by `box-secrets`; never printed or written) and
 * PLAYWRIGHT_BROWSERS_PATH at an installed Chromium.
 *
 * For every console shot of lib/shots.catalogue.json, in en and ar, light and dark, it signs in as
 * the shot's demo person, opens the shot's path, waits for its `focus` anchor when it has one, checks
 * the page really is in that language and mode, and captures at 2x into
 * public/shots/<lang>/<mode>/<id>.png: cropped to the `focus` anchor (with a margin) or the `crop`
 * band, the whole viewport otherwise. Then it rewrites lib/shots.generated.json, the list of
 * captures that exist. A shot that fails is reported and left out; the run then exits 1.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CONSOLE_SCALE,
  SHOT_LANGS,
  SHOT_MODES,
  captureFile,
  capturePlan,
  clipAround,
  clipBand,
  consoleStorage,
  manifestKey,
  manifestProblems,
  missingCaptures,
  pageMismatch,
  readShotInputs,
  unknownIds,
  updateManifest,
  validateCatalogue,
} from "../src/functions/shot-plan.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../../..");
const catalogue = JSON.parse(readFileSync(join(app, "src/constants/shots.catalogue.json"), "utf8"));
const manifestPath = join(app, "src/constants/shots.generated.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

const args = process.argv.slice(2);
const valueOf = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = args.filter(
  (a, i) => !a.startsWith("--") && !["--lang", "--mode"].includes(args[i - 1] ?? ""),
);
const langs = valueOf("--lang") ? [valueOf("--lang")] : SHOT_LANGS;
const modes = valueOf("--mode") ? [valueOf("--mode")] : SHOT_MODES;

/** Check the catalogue and the arguments; print the problems. True when there are none. */
function checked() {
  const problems = [
    ...validateCatalogue(catalogue, readShotInputs(root)),
    ...manifestProblems(manifest, catalogue).map(
      (k) => `lib/shots.generated.json: "${k}" names no shot`,
    ),
    ...unknownIds(catalogue, "console", only).map(
      (id) => `${id}: not a console shot in the catalogue`,
    ),
    ...langs
      .filter((l) => !SHOT_LANGS.includes(l))
      .map((l) => `--lang ${l}: one of ${SHOT_LANGS.join(", ")}`),
    ...modes
      .filter((m) => !SHOT_MODES.includes(m))
      .map((m) => `--mode ${m}: one of ${SHOT_MODES.join(", ")}`),
  ];
  for (const p of problems) console.error(`screenshots: ${p}`);
  return problems.length === 0;
}

const runs = capturePlan(catalogue, { app: "console", only, langs, modes });

if (args.includes("--plan")) {
  const ok = checked();
  for (const r of runs) console.log(`${r.lang}/${r.mode}  ${r.person}  ${r.ids.join(" ")}`);
  const missing = missingCaptures(catalogue, manifest, "console");
  console.log(
    `screenshots: ${runs.length} runs, ${runs.reduce((n, r) => n + r.ids.length, 0)} captures; ${missing.length} not taken yet`,
  );
  process.exit(ok ? 0 : 1);
}

if (!checked()) process.exit(1);

const base = process.env.CONSOLE_URL ?? "http://localhost:3200";
const password = process.env.PREVIEW_DEMO_PASSWORD;
if (!password) {
  console.error(
    "screenshots: PREVIEW_DEMO_PASSWORD is not set: run this through `box-secrets --`.",
  );
  process.exit(2);
}
try {
  const res = await fetch(`${base}/sign-in`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
} catch (error) {
  console.error(
    `screenshots: the console preview does not answer at ${base} (${String(error.message)}). Start it, the API and the demo seed first (apps/academorix/docs/src/internal/standards/demo-accounts.md).`,
  );
  process.exit(2);
}

// Only the capture needs a browser, so --plan runs where Playwright has none.
const { chromium } = await import("playwright");
const captured = [];
const failed = [];
const browser = await chromium.launch();
try {
  for (const run of runs) {
    const context = await browser.newContext({
      colorScheme: run.mode,
      deviceScaleFactor: CONSOLE_SCALE,
      locale: run.lang === "ar" ? "ar-AE" : "en-GB",
      viewport: { width: 1440, height: 900 },
    });
    await context.addInitScript(
      (pairs) => {
        for (const [key, value] of pairs) window.localStorage.setItem(key, value);
      },
      consoleStorage(run.lang, run.mode, new Date().toISOString()),
    );
    const page = await context.newPage();
    try {
      await page.goto(`${base}/sign-in`, { waitUntil: "networkidle" });
      await page.locator('input[type="email"], input[name="email"]').first().fill(run.person);
      await page.locator('input[type="password"]').first().fill(password);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), { timeout: 30000 });
    } catch (error) {
      for (const id of run.ids)
        failed.push(
          `${manifestKey(run.lang, run.mode, id)}: sign-in failed (${String(error.message).split("\n")[0]})`,
        );
      await context.close();
      continue;
    }
    for (const id of run.ids) {
      const key = manifestKey(run.lang, run.mode, id);
      const spec = catalogue[id];
      try {
        const viewport = { width: spec.width, height: spec.height };
        await page.setViewportSize(viewport);
        await page.goto(`${base}${spec.path}`, { waitUntil: "networkidle" });
        const focus = spec.focus ? page.locator(`[data-guide-id="${spec.focus}"]`).first() : null;
        if (focus) await focus.waitFor({ state: "visible", timeout: 15000 });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await page.waitForTimeout(1000);
        const seen = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
          dark: document.documentElement.classList.contains("dark"),
        }));
        const wrong = pageMismatch(seen, run.lang, run.mode);
        if (wrong.length) throw new Error(wrong.join("; "));
        // At the top of the page the viewport and the page share one origin, so the clip is exact.
        await page.evaluate(() => window.scrollTo(0, 0));
        let clip;
        if (focus) {
          clip = clipAround(await focus.boundingBox(), viewport);
          if (!clip)
            throw new Error(`focus "${spec.focus}" is not inside the shot: raise its height`);
        } else if (spec.crop) clip = clipBand(spec.crop, spec.width);
        const file = captureFile(app, run.lang, run.mode, id);
        mkdirSync(dirname(file), { recursive: true });
        await page.screenshot({
          path: file,
          animations: "disabled",
          caret: "hide",
          ...(clip ? { clip } : {}),
        });
        captured.push(key);
        console.log(key);
      } catch (error) {
        failed.push(`${key}: ${String(error.message).split("\n")[0]}`);
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  writeFileSync(
    manifestPath,
    `${JSON.stringify(updateManifest(manifest, captured, catalogue), null, 2)}\n`,
  );
}
for (const f of failed) console.error(`screenshots: not taken ${f}`);
console.log(`screenshots: ${captured.length} taken, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
