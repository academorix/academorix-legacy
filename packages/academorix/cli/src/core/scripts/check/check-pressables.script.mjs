#!/usr/bin/env node
/*
 * Pressables ratchet (ui.md "Every interactive element has every state"; register C-25.15).
 *
 * Whatever a person presses is a HeroUI or HeroUI Pro component, or the shared pressable built on
 * React Aria (it sets hover, pressed, focus-visible, selected, disabled and loading). Oversight
 * enforces that strictly with its own `scripts/check-pressables.mjs` and `src/components/pressable.tsx`.
 * The other web apps (console, Ops console, website, sites) still hold older sites, so this counts
 * them per file and freezes today's counts in `pressables-baseline.json` (rule → repo path → count):
 *
 *   button        a raw `<button>`
 *   anchor        a raw `<a>`
 *   on-click      an `onClick=` (HeroUI and the pressable take `onPress`)
 *   role          `role="button"` or `role="link"` written by hand
 *   router-link   the router's `<Link to=>` / `<NavLink to=>`
 *
 * A file over its baseline (or a new file with any) fails; a file under it fails too, so the
 * baseline only ever shrinks (rerun with `--write`). Each site goes away when its screen moves to
 * the kit or the shared pressable. Comments and tests are not counted.
 *
 * The academy sites (`apps/sites/renderer`) are library-free (ui.md "Public academy sites: library-free" and
 * "navigation as plain links", CTO 27 Nov 2026): no HeroUI, so their shared pressables are three
 * primitive files of their own (`SITE_PRIMITIVES`): `SiteNavLink` (nav-link.tsx) and `ExtLink`
 * (ext.tsx) for links, `SiteButton` (site-button.tsx) for buttons. Inside those files the raw
 * element each one draws is the primitive itself and is not counted; any other rule still is.
 * Everywhere else in the sites a raw `<a>`, `<button>` or `onClick` counts like any other site.
 *
 * React Aria render targets (`RENDER_TARGETS`) are the other files whose raw element is not a site:
 * a file that only draws the DOM element a React Aria component hands to its `render` override,
 * with every prop and behaviour React Aria's, because React Aria drops one attribute the standard
 * needs. Each entry names the component, the attribute and the rule; a target file is exempt for
 * that rule only, and any other element or rule in it still counts. A new entry is reviewed like a
 * change to this check (it is one).
 *
 *   node packages/academorix/cli/bin/academorix.mjs check pressables <dir> [<dir> …] [--write]
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

// PRESSABLES_ROOT stands in for the repository root in the tests (a temp tree with apps/sites/renderer/…).
const repo = resolve(
  process.env.PRESSABLES_ROOT ?? new URL("../../../../../../..", import.meta.url).pathname,
);
const baselinePath =
  process.env.PRESSABLES_BASELINE ?? join(repo, ".generated/pressables-baseline.json");
const args = process.argv.slice(2);
const write = args.includes("--write");
const dirs = args.filter((a) => a !== "--write").map((d) => resolve(d));
if (!dirs.length) {
  console.error("usage: check-pressables.mjs <dir> [<dir> …] [--write]");
  process.exit(2);
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "generated",
  "public",
  "scripts",
  "test",
  "tests",
  "__tests__",
  "e2e",
]);
const EXT = /\.tsx$/;
const EXEMPT_FILE = /\.(test|spec)\.tsx$/;

const RULES = {
  button: /<button\b/g,
  // A JSX <a>, or React's createElement("a") (bare or React.createElement), which draws the same
  // anchor without the JSX; the DOM's document.createElement("a") for a download is not a site.
  anchor:
    /<a(?=[\s>])|(?<![.\w$])createElement\(\s*["'`]a["'`]|\bReact\.createElement\(\s*["'`]a["'`]/g,
  "on-click": /\bonClick\s*=/g,
  role: /\brole=["'{]+(?:button|link)\b/g,
  "router-link": /<(?:Link|NavLink)\b[^>]*\bto=/g,
};
const HINT = {
  button: "a raw <button>: use a HeroUI Button or the shared pressable",
  anchor: "a raw <a>: use a HeroUI Link or the shared pressable with `href`",
  "on-click": "an onClick: a pressable takes onPress (HeroUI, or the shared pressable)",
  role: "a hand-made role: use a HeroUI component or the shared pressable",
  "router-link": "the router's link: use a HeroUI Link or the shared pressable with `href`",
};

/** The sites' primitives (repo path → the rules whose raw element the file is): nowhere else. */
export const SITE_PRIMITIVES = {
  "apps/sites/renderer/src/components/site/nav-link.tsx": ["anchor"],
  "apps/sites/renderer/src/components/site/ext.tsx": ["anchor"],
  "apps/sites/renderer/src/components/site/site-button.tsx": ["button", "on-click"],
};

/** React Aria render targets (repo path → the rules whose raw element the file is): nowhere else. */
export const RENDER_TARGETS = {
  // HeroUI `Tabs.Tab` with an `href` (React Aria's tab drawn as an anchor) drops `aria-current`,
  // which ui.md 5g.3 "Current place" requires on the current link tab; `LinkTabAnchor` draws the
  // tab's own anchor with React Aria's props and adds only that attribute.
  "apps/academorix/console/src/components/platform/link-tab-anchor.tsx": ["anchor"],
};

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, (m) => m.replace(/[^\n]/g, " "));
}

/** Sites per rule in one file's source. */
export function countSites(src) {
  const code = stripComments(src);
  return Object.fromEntries(
    Object.entries(RULES).map(([rule, re]) => [rule, code.match(re)?.length ?? 0]),
  );
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(p);
    } else if (EXT.test(name) && !EXEMPT_FILE.test(name)) yield p;
  }
}

const names = Object.keys(RULES);
const counts = Object.fromEntries(names.map((r) => [r, {}]));
for (const dir of dirs) {
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const path = relative(repo, file);
    const sites = countSites(readFileSync(file, "utf8"));
    const key = path.split(sep).join("/");
    const own = SITE_PRIMITIVES[key] ?? RENDER_TARGETS[key] ?? [];
    for (const rule of names)
      if (sites[rule] && !own.includes(rule)) counts[rule][path] = sites[rule];
  }
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : {};
const scanned = (path) => dirs.some((d) => resolve(repo, path).startsWith(d + "/"));

if (write) {
  const next = {};
  for (const rule of names) {
    const kept = Object.entries(baseline[rule] ?? {}).filter(([p]) => !scanned(p));
    const merged = Object.fromEntries([...kept, ...Object.entries(counts[rule])]);
    next[rule] = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));
  }
  writeFileSync(baselinePath, JSON.stringify(next, null, 2) + "\n");
  console.log(
    `pressables: baseline written (${names.map((r) => `${r} ${Object.keys(counts[r]).length} files`).join(", ")})`,
  );
  process.exit(0);
}

const problems = [];
for (const rule of names) {
  for (const [p, n] of Object.entries(counts[rule])) {
    const allowed = baseline[rule]?.[p] ?? 0;
    if (n > allowed)
      problems.push(`${p}: ${n} ${rule} site(s), baseline ${allowed}: ${HINT[rule]}`);
  }
  for (const [p, allowed] of Object.entries(baseline[rule] ?? {})) {
    if (scanned(p) && (counts[rule][p] ?? 0) < allowed)
      problems.push(
        `${p}: ${counts[rule][p] ?? 0} ${rule} site(s), baseline ${allowed}: lower the baseline (rerun with --write)`,
      );
  }
}

if (problems.length) {
  console.error(`pressables: ${problems.length} finding(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(
  `pressables: ok (${names.map((r) => `${r} ${Object.keys(counts[r]).length} baselined files`).join(", ")})`,
);
