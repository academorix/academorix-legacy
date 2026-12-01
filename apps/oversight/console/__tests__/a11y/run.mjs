#!/usr/bin/env node
/*
 * Axe scan of Oversight (apps/academorix/help/src/internal/standards/ui.md section 7: the axe `a11y` and `a11y-rtl` projects). Visits every route of `routes.json` in English and Arabic, light
 * and dark, on a running dev or preview server, runs axe (WCAG 2.0/2.1 A and AA, 2.2 AA) and prints
 * what it found by impact. Exit 1 when any `serious` or `critical` violation is left; `moderate`
 * and `minor` are listed, not blocking.
 *
 *   pnpm --filter @academorix/oversight-console dev                 (in another terminal; port 3400)
 *   node apps/oversight/console/__tests__/a11y/run.mjs                  all routes, en and ar, light and dark
 *   node apps/oversight/console/__tests__/a11y/run.mjs --locales ar --themes dark --only overview,alerts
 *   node apps/oversight/console/__tests__/a11y/run.mjs --base http://localhost:3402 --json out.json
 *
 * No dependency of its own: axe and Playwright are the ones `apps/academorix/journeys` already installs
 * (`@axe-core/playwright`, `@playwright/test`), found through that package, so the lockfile does
 * not change for Oversight.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const e2e = createRequire(join(here, "..", "..", "..", "e2e", "package.json"));
const AxeBuilder = e2e("@axe-core/playwright").default ?? e2e("@axe-core/playwright");
const { chromium } = e2e("@playwright/test");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const base = arg("base", "http://localhost:3400");
const locales = arg("locales", "en,ar").split(",");
const themes = arg("themes", "light,dark").split(",");
const only = arg("only", "").split(",").filter(Boolean);
const jsonOut = arg("json", "");
const { routes } = JSON.parse(readFileSync(join(here, "routes.json"), "utf8"));
const wanted = routes.filter(
  (r) => only.length === 0 || only.includes(r.name.replaceAll(" ", "-")),
);

const IMPACT = ["critical", "serious", "moderate", "minor"];
const results = [];
const browser = await chromium.launch();
for (const locale of locales) {
  for (const theme of themes) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(
      ([l, t]) => {
        try {
          localStorage.setItem("academorix.oversight.locale", l);
          localStorage.setItem("academorix.oversight.theme", t);
        } catch {
          /* storage blocked */
        }
      },
      [locale, theme],
    );
    const page = await context.newPage();
    let signedIn = false;
    const signIn = async () => {
      await page.goto(base + "/", { waitUntil: "load" });
      const button = page.getByRole("button", { name: /Continue with your|المتابعة/ }).first();
      await button.waitFor({ timeout: 10000 });
      await button.click();
      await page.waitForTimeout(1500);
      signedIn = true;
    };
    for (const route of wanted) {
      if (route.session !== false && !signedIn) await signIn();
      if (route.session === false && signedIn) {
        // a fresh, signed-out context for the public pages
        continue;
      }
      await page.goto(base + route.path, { waitUntil: "load" });
      await page.waitForTimeout(route.wait ?? 1800);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const v of violations)
        results.push({
          locale,
          theme,
          route: route.name,
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
          count: v.nodes.length,
        });
      console.log(`${locale}/${theme}  ${route.name}: ${violations.length} rule(s)`);
    }
    await context.close();
  }
}
await browser.close();

// Public pages are scanned signed out, in a context of their own.
const publicRoutes = wanted.filter((r) => r.session === false);
if (publicRoutes.length) {
  const browser2 = await chromium.launch();
  for (const locale of locales) {
    for (const theme of themes) {
      const context = await browser2.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addInitScript(
        ([l, t]) => {
          try {
            localStorage.setItem("academorix.oversight.locale", l);
            localStorage.setItem("academorix.oversight.theme", t);
          } catch {
            /* storage blocked */
          }
        },
        [locale, theme],
      );
      const page = await context.newPage();
      for (const route of publicRoutes) {
        await page.goto(base + route.path, { waitUntil: "load" });
        await page.waitForTimeout(route.wait ?? 1800);
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        for (const v of violations)
          results.push({
            locale,
            theme,
            route: route.name,
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
            count: v.nodes.length,
          });
        console.log(`${locale}/${theme}  ${route.name} (signed out): ${violations.length} rule(s)`);
      }
      await context.close();
    }
  }
  await browser2.close();
}

if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 2));
console.log("\n--- violations by impact ---");
let blocking = 0;
for (const impact of IMPACT) {
  const list = results.filter((r) => r.impact === impact);
  if (impact === "critical" || impact === "serious") blocking += list.length;
  console.log(`${impact}: ${list.length}`);
  const byRule = new Map();
  for (const r of list) {
    const key = `${r.id}: ${r.help}`;
    const entry = byRule.get(key) ?? { where: new Set(), nodes: new Set(), count: 0 };
    entry.where.add(`${r.locale}/${r.theme} ${r.route}`);
    for (const n of r.nodes) entry.nodes.add(n);
    entry.count += r.count;
    byRule.set(key, entry);
  }
  for (const [key, e] of byRule)
    console.log(
      `  ${key}\n    on ${e.where.size} page(s), ${e.count} node(s), e.g. ${[...e.nodes].slice(0, 3).join(" | ")}`,
    );
}
process.exit(blocking > 0 ? 1 : 0);
