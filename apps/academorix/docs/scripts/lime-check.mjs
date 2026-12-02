#!/usr/bin/env node
/*
 * The lime budget check (Help Centre style v2, ACA-2680): lime stays under 3 % of every article view
 * (lib/lime-share.mjs says what counts as lime and why).
 *
 *   pnpm --filter @academorix/docs lime:check <png|folder> …          measure pictures already taken
 *   pnpm --filter @academorix/docs lime:check --plan [prefix]          list the article views (no browser)
 *   pnpm --filter @academorix/docs lime:check --site [url] [prefix] [--out <folder>]
 *
 * --site opens every article view on a running Help Centre (HELP_URL or the url given, default
 * http://localhost:3200, from `pnpm --filter @academorix/docs dev` or a preview build): the first
 * 1440 x 900 screen, the English page in light and dark and each translation in light, checks the page
 * really is in that language and theme, and measures it; --out keeps the captures. It runs where a
 * browser is (the Mac lane; box agents have none), with PLAYWRIGHT_BROWSERS_PATH at an installed
 * Chromium. A prefix ("academorix/schedule") narrows the views. Prints one line per view or picture
 * and exits 1 when any holds more than the budget, 2 when there is nothing to measure.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  LIME_BUDGET,
  LIME_VIEWPORT,
  limeCaptureName,
  limeShare,
  limeViews,
} from "../src/functions/lime-share.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = join(app, "src", "content", "docs");
const args = process.argv.slice(2);

/** Every file under `dir` that `keep` accepts, relative to `dir`. */
function walk(dir, keep) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path, keep).map((f) => join(name, f));
    return keep(name) ? [name] : [];
  });
}

const line = (name, share) =>
  `${share > LIME_BUDGET ? "OVER" : "ok  "}  ${share.toFixed(2).padStart(6)} %  ${name}`;

/** Prints the closing line and exits: 1 when any share is over the budget. */
function finish(results) {
  const over = results.filter((r) => r.share > LIME_BUDGET);
  console.log(
    `lime:check: ${results.length} view(s), ${over.length} over the ${LIME_BUDGET} % budget`,
  );
  process.exit(over.length ? 1 : 0);
}

const flagged = new Set(["--out"]);
const plain = args.filter((a, i) => !a.startsWith("--") && !flagged.has(args[i - 1] ?? ""));

if (args.includes("--plan") || args.includes("--site")) {
  const site = args.includes("--site");
  const url = plain.find((a) => /^https?:\/\//.test(a));
  const prefix = plain.find((a) => a !== url);
  const views = limeViews(walk(content, (n) => n.endsWith(".mdx"))).filter(
    (v) => !prefix || v.path.split("/").slice(2).join("/").startsWith(prefix),
  );
  if (!site) {
    for (const v of views) console.log(`${v.lang}/${v.mode}  ${v.path}`);
    console.log(`lime:check: ${views.length} article views`);
    process.exit(views.length ? 0 : 2);
  }
  if (!views.length) {
    console.error(`lime:check: no article view matches "${prefix}"`);
    process.exit(2);
  }
  const base = (url ?? process.env.HELP_URL ?? "http://localhost:3200").replace(/\/$/, "");
  const outAt = args.indexOf("--out");
  const out = outAt >= 0 ? resolve(args[outAt + 1] ?? ".") : undefined;
  if (out) mkdirSync(out, { recursive: true });
  try {
    const res = await fetch(`${base}${views[0].path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (error) {
    console.error(
      `lime:check: the Help Centre does not answer at ${base} (${String(error.message)}). Start \`pnpm --filter @academorix/docs dev\` first.`,
    );
    process.exit(2);
  }
  // Only the site check needs a browser, so --plan and pictures run where Playwright has none.
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const view of views) {
      const context = await browser.newContext({ viewport: LIME_VIEWPORT, deviceScaleFactor: 1 });
      // next-themes reads the theme from storage before the first paint.
      await context.addInitScript((mode) => window.localStorage.setItem("theme", mode), view.mode);
      const page = await context.newPage();
      await page.goto(`${base}${view.path}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      const seen = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        dark: document.documentElement.classList.contains("dark"),
      }));
      if (seen.lang !== view.lang || seen.dark !== (view.mode === "dark")) {
        console.error(
          `lime:check: ${view.path} opened as ${seen.lang}/${seen.dark ? "dark" : "light"}`,
        );
        process.exitCode = 1;
      }
      const shot = await page.screenshot({ type: "png" });
      if (out) writeFileSync(join(out, limeCaptureName(view)), shot);
      const share = limeShare(shot);
      results.push({ share });
      console.log(line(`${view.lang}/${view.mode}  ${view.path}`, share));
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (process.exitCode === 1) process.exit(1);
  finish(results);
}

const pictures = plain.flatMap((p) => {
  const path = resolve(p);
  if (statSync(path).isDirectory()) {
    return walk(path, (n) => n.toLowerCase().endsWith(".png")).map((f) => join(path, f));
  }
  return [path];
});
if (!pictures.length) {
  console.error(
    "lime:check: name PNG pictures or folders, or use --plan / --site (see the header)",
  );
  process.exit(2);
}
const results = pictures.map((path) => {
  const share = limeShare(readFileSync(path));
  console.log(line(relative(process.cwd(), path) || basename(path), share));
  return { share };
});
finish(results);
