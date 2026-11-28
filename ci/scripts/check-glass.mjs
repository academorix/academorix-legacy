#!/usr/bin/env node
/*
 * Glass on the floating tier only (docs/standards/ui.md 5e "Glass, on the floating tier only").
 *
 * One utility draws glass: `glass` (and `glass is-floating`), a Tailwind `@utility` generated into
 * `@academorix/theming/roles.css` (`css/native.css` for Uniwind) from `GLASS` in the theming package.
 * No screen and no stylesheet writes a backdrop blur itself. This check reads every source file under
 * `apps` and `packages` (CSS, TS, TSX, JS) and fails on a backdrop filter written anywhere else:
 *
 *   - a Tailwind class (`backdrop-blur`, `backdrop-blur-xl`, `backdrop-saturate-150`, `backdrop-filter`, …);
 *   - a CSS declaration (`backdrop-filter: …`, `-webkit-backdrop-filter: …`), also inside a string;
 *   - an inline style (`backdropFilter`, `WebkitBackdropFilter`).
 *
 * What may stay, by role (never a list of files to excuse):
 *
 *   - the files whose role is the glass itself: the utility's generator and the generated theme layer
 *     that carries it (`packages/figentra/theming`), and the landing's tone-aware recipe
 *     (`apps/web/styles/land/glass.css`, ui.md "The landing's top stack");
 *   - the scrim, the one overlay backdrop recipe of ui.md "Overlays" (the page colour at 55 % plus a
 *     6 px blur): `blur(6px)`, `var(--overlay-scrim-blur)` or the class `backdrop-blur-[6px]`;
 *   - the iOS 26 liquid glass a phone frame draws as part of the device's chrome (ui.md "Frames": the
 *     floating tab bar and its buttons): `blur(14px) saturate(1.8)`;
 *   - a fallback that removes the blur (`none`, `backdrop-blur-none`, `backdrop-filter-none`).
 *
 * Not read: tests (`*.test.*`, `*.spec.*`), type declarations, comments, and build output (`dist`,
 * `generated`, `public`: built from the sources this check reads, or published versions frozen as shipped).
 *
 *   pnpm glass:check                      (CI's "Repository checks" step)
 *   node ci/scripts/check-glass.mjs <dir> [<dir> …]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const repo = resolve(new URL("../..", import.meta.url).pathname);

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".expo",
  ".turbo",
  "build",
  "coverage",
  "generated",
  "public",
  "target",
  "out",
]);
const EXT = /\.(css|tsx|ts|jsx|mjs|js)$/;
const EXEMPT_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|\.d\.ts$/;

/** Files whose role is the glass itself (repo paths). */
const GLASS_FILES = [
  {
    role: "the glass utility's generator",
    test: (p) => p === "packages/figentra/theming/src/build/theme-css.ts",
  },
  {
    role: "the generated theme layer that carries the glass utility",
    test: (p) => /^packages\/figentra\/theming\/css\/(?:roles|native)\.css$/.test(p),
  },
  {
    role: "the landing's tone-aware glass",
    test: (p) => p === "apps/web/styles/land/glass.css",
  },
];

/** Declaration values that may stay, by the recipe they are. */
const VALUE_ROLES = [
  ["a fallback", /^none$/],
  ["the scrim", /^(?:blur\(6px\)|var\(--overlay-scrim-blur\))$/],
  ["a phone frame's iOS chrome", /^blur\(14px\) saturate\(1\.8\)$/],
];
/** Tailwind classes that may stay. */
const CLASS_ROLES = [
  ["a fallback", /^backdrop-(?:blur|filter)-none$/],
  ["the scrim", /^backdrop-blur-\[6px\]$/],
];

const DECLARATION = /(?:-webkit-)?backdrop-filter\s*:\s*([^;}"'`\n]+)/g;
const INLINE_STYLE = /\b(?:Webkit)?[Bb]ackdropFilter\s*:\s*["'`]([^"'`]+)["'`]/g;
const CLASS =
  /(?<![\w/-])backdrop-(?:blur|filter|saturate|brightness|contrast|grayscale|hue-rotate|invert|opacity|sepia)(?:-(?:\[[^\]\s]*\]|[\w./]+))?(?![\w-])/g;

/** The source with its comments blanked (lengths kept, so line numbers hold). */
function stripComments(text, path) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  let out = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (!path.endsWith(".css"))
    out = out.replace(/(^|[^:\w"'`])\/\/[^\n]*/g, (m, lead) => lead + blank(m.slice(lead.length)));
  return out;
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

/**
 * The backdrop filters in one file that are outside the glass utility and its roles.
 * @param {string} path the repo path (forward slashes)
 * @param {string} text the file's source
 * @returns {{ path: string, line: number, found: string }[]}
 */
export function scan(path, text) {
  if (GLASS_FILES.some((f) => f.test(path))) return [];
  const findings = [];
  let src = stripComments(text, path);
  const keep = (value, roles) => roles.some(([, re]) => re.test(value.trim()));
  for (const re of [DECLARATION, INLINE_STYLE]) {
    src = src.replace(re, (m, value, index) => {
      if (!keep(value, VALUE_ROLES))
        findings.push({ path, line: lineOf(src, index), found: m.trim() });
      return m.replace(/[^\n]/g, " ");
    });
  }
  if (!path.endsWith(".css"))
    for (const m of src.matchAll(CLASS))
      if (!keep(m[0], CLASS_ROLES))
        findings.push({ path, line: lineOf(src, m.index), found: m[0] });
  return findings.sort((a, b) => a.line - b.line);
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (EXT.test(name) && !EXEMPT_FILE.test(name)) yield p;
  }
}

function main(argv) {
  const dirs = argv.length
    ? argv.map((d) => resolve(d))
    : [join(repo, "apps"), join(repo, "packages")];
  let files = 0;
  const findings = [];
  for (const dir of dirs)
    for (const file of walk(dir)) {
      files++;
      const path = relative(repo, file).split(sep).join("/");
      findings.push(...scan(path, readFileSync(file, "utf8")));
    }
  for (const f of findings)
    console.error(
      `check-glass: ${f.path}:${f.line} writes a backdrop filter (${f.found}). Glass is drawn only by the ` +
        "`glass` utility (`glass is-floating` for a floating part) on the floating tier; anything else is solid " +
        '(docs/standards/ui.md 5e "Glass, on the floating tier only").',
    );
  if (findings.length) process.exit(1);
  console.log(`check-glass: ok (${files} files)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2));
