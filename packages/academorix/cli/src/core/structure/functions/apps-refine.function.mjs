// Academorix file contract:
// Purpose: the refine stage of the apps area (ACA-2841, Window B): once a unit sits in its product folder, everything it owns goes under src/ (owner rule b), every file below a kind folder carries its kind (`<name>.<kind>.<ext>`), and every folder and file is lowercase kebab-case. This module plans those moves from the file list of a unit, with the same lists the strict layout check reads.
// Boundary: pure planning: reads nothing, writes nothing; the moves are applied by the apps rule of the shared move tool (apply in apps-apply.function.mjs), which rewrites every import and path string they change.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (sections 4 and 7) and packages/academorix/cli/AGENTS.md (structure commands)
import { posix } from "node:path";

/** Kind folders: a code file below one carries the kind suffix. The strict layout check holds the same list (layout-rules.config.mjs, KIND_FOLDERS). */
export const KIND_FOLDERS = {
  actions: "action",
  queries: "query",
  models: "model",
  schemas: "schema",
  events: "event",
  listeners: "listener",
  errors: "error",
  constants: "constant",
  enums: "enum",
  types: "type",
  functions: "function",
  stores: "store",
  services: "service",
  seeders: "seeder",
  interfaces: "interface",
  config: "config",
  build: "plugin",
  boot: "function",
};

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FILE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:@[0-9]x)?(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const ROUTE_SEGMENT = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;
const CODE = /\.[cm]?[jt]sx?$/;
const TEST_OR_SPEC = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const GENERATED_FILE = /\.generated\.[cm]?[jt]sx?$/;
const SUPPORT_DIR = /^__[a-z0-9-]+__$/;
const FILE_ALLOW = new Set([
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "TRANSLATIONS.md",
  "SPEC.md",
  "CLAUDE.md",
  "LICENSE",
  "NOTICE",
  "Dockerfile",
  "Makefile",
  "Procfile",
  "Gemfile",
  "Podfile",
]);
/** Names a framework requires (Expo Router, Next.js, Cloudflare, Encore, locale files). Same list as the check. */
const FRAMEWORK_FILES = [
  { re: /^Dockerfile\.[a-z0-9-]+$/ },
  { re: /^_layout\.[jt]sx?$/ },
  { re: /^\+(?:not-found|html|native-intent|middleware)\.[jt]sx?$/ },
  { re: /^\[{1,2}(?:\.\.\.)?[A-Za-z0-9_-]+\]{1,2}(?:\.[a-z0-9]+)+$/ },
  { re: /^\d+_[a-z0-9_]+\.(?:up|down)\.sql$/ },
  {
    re: /^[a-z]{2,3}(?:-[A-Z][A-Za-z]{1,3})?(?:\.schema)?\.json$/,
    under: ["locales", "lang", "languages"],
  },
  { re: /^[a-z0-9-]+-[a-z]{2,3}_[A-Z]{2}\.(?:po|mo|json)$/, under: ["languages"] },
  { re: /^(?:LICEN[CS]E|OFL|NOTICE|COPYING)(?:[-.][A-Za-z0-9.-]+)?$/ },
  { re: /^_(?:headers|redirects|routes\.json|worker\.js)$/ },
  { re: /^\.[A-Za-z0-9][A-Za-z0-9._-]*$/ },
];
const FRAMEWORK_DIRS = [
  /^\[{1,2}(?:\.\.\.)?[A-Za-z0-9_-]+\]{1,2}$/,
  /^\([a-z0-9-]+\)$/,
  /^@[a-z0-9-]+$/,
  /^__[a-z0-9-]+__$/,
  /^\.[a-z0-9][a-z0-9._-]*$/,
  /^v\d+(?:\.\d+){0,2}$/,
  /^LICENSES$/,
];
const NAMING_EXEMPT = [
  /(?:^|\/)src-tauri\//,
  /(?:^|\/)(?:ios|android)\//,
  /(?:^|\/)\.?generated\//,
  /\.(?:swift|kt|java|m|mm|h|gradle|podspec|xcprivacy|plist|entitlements|pbxproj)$/,
];

/** `FooBar_baz` -> `foo-bar-baz`; `_blob` -> `blob`; a run of separators is one dash. */
export const kebabOf = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .toLowerCase()
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .replace(/-+(?=\.|$)/g, "");

const dirOk = (name, segments, index) =>
  KEBAB.test(name) ||
  FRAMEWORK_DIRS.some((re) => re.test(name)) ||
  (segments[0] === "apps" && segments.slice(1, index).includes("app") && ROUTE_SEGMENT.test(name));

const fileOk = (name, dirs) =>
  FILE_ALLOW.has(name) ||
  FILE_NAME.test(name) ||
  FRAMEWORK_FILES.some(
    (p) => p.re.test(name) && (!p.under || p.under.some((d) => dirs.includes(d))),
  ) ||
  dirs.includes("LICENSES");

/**
 * The longest `move` entry that covers a unit-relative path (`from` ending in `/` is a folder, anything else one file), or null.
 * @param {string} rel
 * @param {{ from: string, to: string }[]} moves
 */
export function moveOf(rel, moves) {
  let best = null;
  for (const m of moves) {
    const hit = m.from.endsWith("/") ? rel.startsWith(m.from) : rel === m.from;
    if (hit && (!best || m.from.length > best.from.length)) best = m;
  }
  return best ? best.to + rel.slice(best.from.length) : null;
}

/**
 * The kebab-case spelling of a unit-relative path: only the folders and the file the check would flag change. A name that
 * cannot be spelled as kebab case (`_blob`) is left and listed in `notes`: it needs an explicit `move`.
 */
export function kebabPath(unit, rel, notes = []) {
  const full = `${unit}/${rel}`;
  if (NAMING_EXEMPT.some((re) => re.test(full))) return rel;
  const segments = full.split("/");
  const unitDepth = unit.split("/").length;
  const out = [...segments];
  for (let i = unitDepth; i < segments.length - 1; i++) {
    if (dirOk(segments[i], segments, i)) continue;
    const next = kebabOf(segments[i]);
    if (KEBAB.test(next)) out[i] = next;
    else notes.push(`${full}: folder ${segments[i]} has no kebab-case spelling; name it in a move`);
  }
  const name = segments.at(-1);
  if (!fileOk(name, segments.slice(0, -1))) {
    const next = kebabOf(name);
    if (FILE_NAME.test(next)) out[out.length - 1] = next;
    else notes.push(`${full}: file ${name} has no kebab-case spelling; name it in a move`);
  }
  return out.slice(unitDepth).join("/");
}

/**
 * An app's route tree (Expo Router, the Next.js app router: `app/` or `src/app/`): its folders are URL segments, so a route
 * folder named like a kind (`events/[id].tsx` is the /events/[id] screen) is no kind folder, and its files keep their names.
 */
export const ROUTE_TREE = /^(?:src\/)?app\//;

/** The kind suffix a unit-relative code file must carry, or null (index files, `.d.ts`, tests, generated files, anything under a `__tests__`-style folder, an app's route tree). */
export function kindOfPath(rel) {
  if (
    !CODE.test(rel) ||
    rel.endsWith(".d.ts") ||
    TEST_OR_SPEC.test(rel) ||
    GENERATED_FILE.test(rel)
  )
    return null;
  const base = posix.basename(rel);
  if (/^index\.[cm]?[jt]sx?$/.test(base)) return null;
  const dirs = rel.split("/").slice(0, -1);
  if (dirs.some((d) => SUPPORT_DIR.test(d))) return null;
  if (ROUTE_TREE.test(rel)) return null;
  for (let i = dirs.length - 1; i >= 0; i--)
    if (Object.hasOwn(KIND_FOLDERS, dirs[i])) return KIND_FOLDERS[dirs[i]];
  return null;
}

/** `foo.ts` below a `functions/` folder becomes `foo.function.ts`; a file that carries its kind stays. */
export function suffixPath(rel) {
  const kind = kindOfPath(rel);
  if (!kind) return rel;
  const base = posix.basename(rel);
  const ext = base.slice(base.lastIndexOf("."));
  const stem = base.slice(0, -ext.length);
  if (stem.endsWith(`.${kind}`) && stem.length > kind.length + 1) return rel;
  return posix.join(posix.dirname(rel), `${stem}.${kind}${ext}`).replace(/^\.\//, "");
}

/**
 * Plans the refine moves of one unit. `unit` is the unit's folder (`apps/academorix/landing`), `files` its tracked files relative to it, `config` the
 * `refine` entry of its layout (`move`: explicit folder and file moves; `kebab` and `suffix`: false turns a pass off; `keep`: folders left as they are).
 * @returns {{ moves: { from: string, to: string }[], notes: string[] }} moves sorted by `from`; a file already in place is absent.
 */
export function planRefine(unit, files, config = {}) {
  const moves = config.move ?? [];
  const keep = config.keep ?? [];
  const notes = [];
  const target = new Map();
  for (const rel of [...files].sort()) {
    let to = moveOf(rel, moves) ?? rel;
    if (!keep.some((k) => rel.startsWith(k))) {
      if (config.kebab !== false) to = kebabPath(unit, to, notes);
      if (config.suffix !== false) to = suffixPath(to);
    }
    if (to !== rel) target.set(rel, to);
  }
  // collisions: two files to one place, or a place that a file already holds and keeps
  const taken = new Map();
  const present = new Set(files);
  for (const [from, to] of [...target].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const holder = taken.get(to);
    if (holder || (present.has(to) && !target.has(to))) {
      notes.push(`${unit}/${from}: ${to} is taken by ${holder ?? to}; left in place`);
      target.delete(from);
      continue;
    }
    taken.set(to, from);
  }
  return {
    moves: [...target]
      .map(([from, to]) => ({ from, to }))
      .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)),
    notes: [...new Set(notes)].sort(),
  };
}
