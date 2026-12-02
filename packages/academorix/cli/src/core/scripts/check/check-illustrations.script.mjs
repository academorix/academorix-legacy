#!/usr/bin/env node
/*
 * No screen draws its own illustration (apps/academorix/docs/src/internal/standards/ui.md, "Illustrations").
 *
 * Every illustration is a drawing of the brand set (`@academorix/brand/illustrations`), shown by
 * `SpotIllustration` / `BrandIllustration` (console, web) or `Illustration` (mobile). A file under
 * an app or a shared package (the `src` of each package under `packages`) that writes its own
 * `<svg>` (or `<svg/>`), makes one with `createElement("svg")`, imports a `.svg` file or imports
 * `react-native-svg` (any deep path) is where a hand drawing starts, so each one must be listed in
 * `illustration-allowlist.json` (repo path → what it draws and why it is not an illustration: the
 * set's renderer, a logo, a pictogram, a chart, a QR code, a signature, a tactics board, a UI
 * preview, a small UI glyph).
 *
 *   - a file that draws and is not listed fails: use the set (add a missing subject to
 *     `packages/academorix/brand/src/core/illustrations.ts` first), or list the file with its reason;
 *   - a listed file under a checked directory that no longer draws (or is gone) fails too, so the
 *     list only holds real exceptions.
 *
 * Exempt: tests (`*.test.*`, `*.spec.*`), type declarations, generated and build folders.
 *
 *   node ../../../bin/academorix.mjs check illustrations <dir> [<dir> …]   (part of each app's `lint`)
 *   pnpm academorix check illustrations   (the shared packages; CI's "Repository checks" step)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const repo = resolve(new URL("../../../../../../..", import.meta.url).pathname);
const allowPath =
  process.env.ILLUSTRATION_ALLOWLIST ??
  join(repo, "packages/academorix/cli/src/config/check/illustration-allowlist.json");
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
/**
 * Where a drawing starts, each with the name the failure message gives it:
 *   - an inline SVG root in JSX or a markup string (`<svg>`, `<svg/>`, `<svg viewBox…>`);
 *   - an SVG element made in code (`createElement("svg")`, `createElementNS(ns, "svg")`);
 *   - an imported or required `.svg` file (a bundler turns it into a component or a URL);
 *   - the native SVG library, its root or any deep path (`react-native-svg/…`), imported,
 *     re-exported, required or loaded with `import()`.
 */
const SOURCES = [
  ["<svg>", /<svg[\s/>]/],
  ['createElement("svg")', /createElement(?:NS)?\([^)]*?["'`]svg["'`]\s*[,)]/],
  [
    "an imported .svg file",
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'`][^"'`\n]+\.svg(?:\?[^"'`\n]*)?["'`]/,
  ],
  [
    "react-native-svg",
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'`]react-native-svg(?:\/[^"'`\n]*)?["'`]/,
  ],
];
/** The first way a file draws, or null. */
function drawsWith(text) {
  for (const [name, re] of SOURCES) if (re.test(text)) return name;
  return null;
}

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
/** Repo path → how it draws. */
const drawing = new Map();
let files = 0;
for (const dir of dirs) {
  if (!existsSync(dir)) continue;
  for (const p of walk(dir)) {
    files++;
    const how = drawsWith(readFileSync(p, "utf8"));
    if (how) drawing.set(key(p), how);
  }
}

const unlisted = [...drawing.keys()].filter((p) => !(p in allow)).sort();
const roots = dirs.map((d) => `${key(d)}/`);
const stale = Object.keys(allow)
  .filter((p) => roots.some((r) => p.startsWith(r)) && !drawing.has(p))
  .sort();

if (unlisted.length || stale.length) {
  for (const p of unlisted)
    console.error(
      `check-illustrations: ${p} draws its own SVG (${drawing.get(p)}). Show a drawing of the brand set instead ` +
        `(SpotIllustration / BrandIllustration on web, Illustration on mobile; add a missing subject to ` +
        `packages/academorix/brand/src/core/illustrations.ts first). If it is not an illustration (a chart, a logo, ` +
        `a QR code, a board), list it in packages/academorix/cli/src/config/check/illustration-allowlist.json with the reason.`,
    );
  for (const p of stale)
    console.error(
      `check-illustrations: ${p} is listed in packages/academorix/cli/src/config/check/illustration-allowlist.json but no longer draws an SVG. Remove the entry.`,
    );
  process.exit(1);
}
console.log(`check-illustrations: ok (${files} files, ${drawing.size} listed drawings)`);
