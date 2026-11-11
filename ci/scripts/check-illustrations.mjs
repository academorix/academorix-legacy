#!/usr/bin/env node
/*
 * No screen draws its own illustration (docs/standards/ui.md, "Illustrations").
 *
 * Every illustration is a drawing of the brand set (`@academorix/brand/illustrations`), shown by
 * `SpotIllustration` / `BrandIllustration` (console, web) or `Illustration` (mobile). A file under
 * an app that writes its own `<svg>` or imports `react-native-svg` is where a hand drawing starts,
 * so each one must be listed in `illustration-allowlist.json` (repo path → what it draws and why
 * it is not an illustration: the set's renderer, a logo, a pictogram, a chart, a QR code, a
 * signature, a tactics board, a UI preview).
 *
 *   - a file that draws and is not listed fails: use the set (add a missing subject to
 *     `packages/academorix/brand/illustrations.ts` first), or list the file with its reason;
 *   - a listed file under a checked directory that no longer draws (or is gone) fails too, so the
 *     list only holds real exceptions.
 *
 * Exempt: tests (`*.test.*`, `*.spec.*`), type declarations, generated and build folders.
 *
 *   node ../../ci/scripts/check-illustrations.mjs <dir> [<dir> …]   (part of each app's `lint`)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const repo = resolve(new URL("../..", import.meta.url).pathname);
const allowPath =
  process.env.ILLUSTRATION_ALLOWLIST ?? join(repo, "ci/scripts/illustration-allowlist.json");
const dirs = process.argv.slice(2).map((d) => resolve(d));
if (!dirs.length) {
  console.error("usage: check-illustrations.mjs <dir> [<dir> …]");
  process.exit(2);
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".expo",
  ".turbo",
  "build",
  "coverage",
  "generated",
]);
const EXT = /\.(tsx|ts|jsx|mjs|js)$/;
const EXEMPT_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|\.d\.ts$/;
/** An inline SVG root (JSX or a markup string) or the native SVG library. */
const DRAWS = /<svg[\s>]|from\s+["']react-native-svg["']|require\(\s*["']react-native-svg["']\s*\)/;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(p);
    } else if (EXT.test(name) && !EXEMPT_FILE.test(p)) yield p;
  }
}

const key = (p) => relative(repo, p).split(sep).join("/");
const allow = existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, "utf8")) : {};
const drawing = new Set();
let files = 0;
for (const dir of dirs) {
  if (!existsSync(dir)) continue;
  for (const p of walk(dir)) {
    files++;
    if (DRAWS.test(readFileSync(p, "utf8"))) drawing.add(key(p));
  }
}

const unlisted = [...drawing].filter((p) => !(p in allow)).sort();
const roots = dirs.map((d) => `${key(d)}/`);
const stale = Object.keys(allow)
  .filter((p) => roots.some((r) => p.startsWith(r)) && !drawing.has(p))
  .sort();

if (unlisted.length || stale.length) {
  for (const p of unlisted)
    console.error(
      `check-illustrations: ${p} draws its own SVG. Show a drawing of the brand set instead ` +
        `(SpotIllustration / BrandIllustration on web, Illustration on mobile; add a missing subject to ` +
        `packages/academorix/brand/illustrations.ts first). If it is not an illustration (a chart, a logo, ` +
        `a QR code, a board), list it in ci/scripts/illustration-allowlist.json with the reason.`,
    );
  for (const p of stale)
    console.error(
      `check-illustrations: ${p} is listed in ci/scripts/illustration-allowlist.json but no longer draws an SVG. Remove the entry.`,
    );
  process.exit(1);
}
console.log(`check-illustrations: ok (${files} files, ${drawing.size} listed drawings)`);
