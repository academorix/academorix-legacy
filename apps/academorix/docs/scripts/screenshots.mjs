#!/usr/bin/env node
/*
 * Screenshots for the Help Centre, taken by script from the demo world (never by hand).
 *
 *   box-secrets -- pnpm --filter @academorix/docs screenshots [console-structure …]
 *
 * Opens the preview console (CONSOLE_URL, default http://localhost:3200; the API on :4900 must
 * be up), signs in as each shot's demo person (apps/academorix/docs/src/internal/standards/demo-accounts.md) with the preview password
 * from the environment (PREVIEW_DEMO_PASSWORD, handed in by `box-secrets`; it is never printed or
 * written), and captures every shot of src/constants/shots.catalogue.json in en and ar, light and dark, into
 * public/shots/<lang>/<mode>/<id>.png. Then it rewrites src/constants/shots.generated.json, the list of
 * captures that exist (`<Screenshot>` shows a plain "not available yet" block for any other).
 *
 * PLAYWRIGHT_BROWSERS_PATH must point at an installed Chromium (/work/cache/ms-playwright on the box).
 * Only the console is captured here; app (mobile) shots wait for a build the script can drive.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalogue = JSON.parse(
  readFileSync(join(root, "src", "constants", "shots.catalogue.json"), "utf8"),
);
const manifestPath = join(root, "src", "constants", "shots.generated.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

const base = process.env.CONSOLE_URL ?? "http://localhost:3200";
const password = process.env.PREVIEW_DEMO_PASSWORD;
if (!password) {
  console.error("PREVIEW_DEMO_PASSWORD is not set: run this through `box-secrets --`.");
  process.exit(2);
}

const only = process.argv.slice(2);
const ids = Object.keys(catalogue).filter(
  (id) => catalogue[id].app === "console" && (only.length === 0 || only.includes(id)),
);
const LANGS = ["en", "ar"];
const MODES = ["light", "dark"];
// The console keeps its language in the browser (lib/i18n.tsx).
const LOCALE_KEY = "academorix.console.locale";

const browser = await chromium.launch();
try {
  for (const lang of LANGS) {
    for (const mode of MODES) {
      const people = [...new Set(ids.map((id) => catalogue[id].as))];
      for (const person of people) {
        const context = await browser.newContext({
          colorScheme: mode,
          locale: lang === "ar" ? "ar-AE" : "en-GB",
          viewport: { width: 1440, height: 900 },
        });
        await context.addInitScript(
          ([key, value]) => window.localStorage.setItem(key, value),
          [LOCALE_KEY, lang],
        );
        const page = await context.newPage();
        await page.goto(`${base}/sign-in`, { waitUntil: "networkidle" });
        await page.locator('input[type="email"], input[name="email"]').first().fill(person);
        await page.locator('input[type="password"]').first().fill(password);
        await page.locator('button[type="submit"]').first().click();
        await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), { timeout: 30000 });
        for (const id of ids.filter((i) => catalogue[i].as === person)) {
          const spec = catalogue[id];
          await page.setViewportSize({ width: spec.width, height: spec.height });
          await page.goto(`${base}${spec.path}`, { waitUntil: "networkidle" });
          await page.waitForTimeout(1500);
          const file = join(root, "public/shots", lang, mode, `${id}.png`);
          mkdirSync(dirname(file), { recursive: true });
          await page.screenshot({ path: file });
          manifest[`${lang}/${mode}/${id}`] = true;
          console.log(`${lang}/${mode}/${id}`);
        }
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(manifestPath, `${JSON.stringify(sorted, null, 2)}\n`);
}
