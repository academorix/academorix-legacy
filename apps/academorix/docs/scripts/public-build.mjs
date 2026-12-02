// Academorix file contract:
// Purpose: finds the internal documents (src/internal: runbooks, security, policies, DPIAs, specs, standards) in the Help Centre's build output, and in the import graph of its public entries.
// Boundary: plain Node, no dependencies, reads files and writes nothing; shared by scripts/check-public-build.mjs (run after `next build`), __tests__/public-build.test.mjs and __tests__/public-import-graph.test.mjs.
// Runtime: node
// Governing contract: .generated/structure/docs.json
//
//   fingerprints  per internal document: its path and up to three of its own sentences, made comparable with rendered
//                 output (words only, lower case); a sentence that also appears in the public articles or the site's
//                 code is shared on purpose and is not a fingerprint
//   scanOutput    every text file of the build output, made comparable the same way, searched for each fingerprint
//   importGraph   every source file reachable by import from the public entries (src/app, source.config.ts)
//   graphLeaks    the reachable files that are, import or name an internal document: the guard that needs no build
//   cssLeaks      every style sheet of the build output (and of the bundled packages) that names an internal document by file name
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";

/** The internal collection, relative to apps/academorix/docs. */
export const INTERNAL_DIR = "src/internal";

/** Folders of the app the check reads as "public": the articles and the code that renders them (src minus src/internal). */
export const PUBLIC_DIRS = ["src"];

const TEXT_EXT = new Set([
  ".md",
  ".mdx",
  ".html",
  ".htm",
  ".json",
  ".jsonc",
  ".csv",
  ".txt",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".rsc",
  ".body",
  ".meta",
  ".xml",
  ".map",
  ".css",
]);
const SKIP_DIRS = new Set(["node_modules", "cache", ".git"]);
const MIN_WORDS = 8;

/** Every file under `dir` (absolute paths), without vendored folders and build caches. */
export function walk(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    if (SKIP_DIRS.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const isText = (path) => TEXT_EXT.has(extname(path).toLowerCase()) || extname(path) === "";

/**
 * Text made comparable across Markdown, HTML, JSON strings and source: entities, escapes, tags and Markdown link
 * targets dropped, every run of non-letters one space, lower case.
 */
export function comparable(text) {
  return ` ${text
    .replace(/\]\([^)\s]*\)/g, "]")
    .replace(/\\u[0-9a-fA-F]{4}/g, " ")
    .replace(/\\[nrt]/g, " ")
    .replace(/&#?\w+;/g, " ")
    .replace(/<[^>]*>/g, " ")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;
}

/** The comparable text of every public source of the app (what may legitimately share a sentence with a document). */
export function publicText(appDir) {
  const internal = join(appDir, INTERNAL_DIR) + sep;
  return PUBLIC_DIRS.flatMap((d) => walk(join(appDir, d)))
    .filter((f) => isText(f) && !f.startsWith(internal))
    .map((f) => comparable(readFileSync(f, "utf8")))
    .join("\n");
}

/**
 * The fingerprints of the internal collection.
 * @param {string} appDir - apps/academorix/docs (absolute).
 * @param {{ shared?: string, perFile?: number }} [options] - `shared`: comparable public text (from publicText).
 * @returns {{ file: string, needle: string }[]} file relative to appDir, POSIX separators.
 */
export function fingerprints(appDir, { shared = "", perFile = 3 } = {}) {
  const root = join(appDir, INTERNAL_DIR);
  const out = [];
  for (const path of walk(root)) {
    const file = relative(appDir, path).split(sep).join("/");
    out.push({ file, needle: comparable(file) });
    if (!isText(path)) continue;
    let picked = 0;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (picked >= perFile) break;
      const needle = comparable(line);
      if (needle.trim().split(" ").length < MIN_WORDS) continue;
      if (shared.includes(needle)) continue;
      out.push({ file, needle });
      picked += 1;
    }
  }
  return out;
}

/**
 * Every fingerprint found in the build output.
 * @param {string[]} outDirs - build output folders (absolute); missing ones are skipped.
 * @returns {{ output: string, file: string, needle: string }[]}
 */
export function scanOutput(outDirs, prints) {
  const leaks = [];
  for (const dir of outDirs) {
    for (const path of walk(dir)) {
      if (!isText(path)) continue;
      const text = comparable(readFileSync(path, "utf8"));
      for (const p of prints) if (text.includes(p.needle)) leaks.push({ output: path, ...p });
    }
  }
  return leaks;
}

// ── The import graph (the guard that runs without a build) ──────────────────────────────────────────────────────────
//
//   importGraph   every source file reachable by import from the app's public entries (src/app, source.config.ts)
//   graphLeaks    the reachable files that are, import, or name an internal document or catalogue

/** Entry points of the public build: every route file under src/app, and the Fumadocs config. */
export const PUBLIC_ENTRIES = ["src/app", "source.config.ts"];

/** Files that make an import resolve: scripts, data and documents (an imported .md or .mdx is reachable too). */
const CODE_EXT = [".ts", ".tsx", ".mjs", ".js", ".jsx", ".mts", ".json"];
const REACH_EXT = [...CODE_EXT, ".md", ".mdx"];
/** Files whose own imports are followed. */
const SCRIPT_EXT = new Set([".ts", ".tsx", ".mjs", ".js", ".jsx", ".mts"]);
const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|\bimport\s+)["']([^"'\n]+)["']/g;

/** Text that names the internal collection or one of its catalogues, whatever file it sits in. */
export const INTERNAL_MARKERS = [
  /src\/internal/,
  /\binternal\/(?:api|standards|runbooks|policies|adr|specs|security)\//,
  /\bapi\/(?:actions|events|endpoints)\.json\b/,
  /\bendpoints\.json\b/,
];

/** The file a specifier of `from` points at, inside the app (null for a package or a file that is not there). */
export function resolveImport(appDir, from, specifier) {
  let base;
  if (specifier.startsWith(".")) base = join(from, "..", specifier);
  else if (specifier.startsWith("@/")) base = join(appDir, specifier.slice(2));
  else return null;
  const bare = base.replace(/\.(?:m?js|jsx)$/, "");
  const candidates = [
    base,
    ...CODE_EXT.map((e) => base + e),
    ...CODE_EXT.map((e) => bare + e),
    ...CODE_EXT.map((e) => join(base, `index${e}`)),
  ];
  for (const c of candidates) {
    try {
      if (statSync(c).isFile()) return c;
    } catch {
      // not this candidate
    }
  }
  return null;
}

/**
 * Every source file reachable by import from the public entries.
 * @param {string} appDir - apps/academorix/docs (absolute).
 * @param {string[]} [entries] - entry files or folders relative to appDir.
 * @returns {string[]} absolute paths, sorted.
 */
export function importGraph(appDir, entries = PUBLIC_ENTRIES) {
  const seen = new Set();
  const queue = entries.flatMap((e) => {
    const path = join(appDir, e);
    try {
      return statSync(path).isDirectory() ? walk(path) : [path];
    } catch {
      return [];
    }
  });
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || !REACH_EXT.includes(extname(file).toLowerCase())) continue;
    seen.add(file);
    if (!SCRIPT_EXT.has(extname(file).toLowerCase())) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(IMPORT_SPECIFIER)) {
      const target = resolveImport(appDir, file, m[1]);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

/**
 * The reachable files that leak: one inside src/internal, one importing a path inside it, or one whose text names the
 * internal collection (a path, a catalogue such as endpoints.json), because a comment travels in the source maps.
 * @returns {{ file: string, reason: string }[]} file relative to appDir, POSIX separators.
 */
export function graphLeaks(appDir, entries = PUBLIC_ENTRIES) {
  const internal = join(appDir, INTERNAL_DIR) + sep;
  const rel = (f) => relative(appDir, f).split(sep).join("/");
  const leaks = [];
  for (const file of importGraph(appDir, entries)) {
    if (file.startsWith(internal)) {
      leaks.push({
        file: rel(file),
        reason: "an internal file is reachable from the public entries",
      });
      continue;
    }
    const text = readFileSync(file, "utf8");
    const marker = INTERNAL_MARKERS.find((re) => re.test(text));
    if (marker)
      leaks.push({ file: rel(file), reason: `names the internal collection (${marker})` });
  }
  return leaks;
}

/** The workspace packages whose sources the docs build bundles into its server chunks (and so into their source maps). */
export const BUNDLED_PACKAGES = ["@academorix/brand", "@academorix/theming"];

/**
 * The bundled workspace packages whose sources name the internal collection: a comment in a shared package travels in
 * the docs build's source maps just like one in the app.
 * @param {string} appDir - apps/academorix/docs (absolute).
 * @param {string} repoDir - the repository root (absolute).
 * @param {string[]} [names] - package names to scan; each must be a `workspace:` dependency of the app.
 * @returns {{ file: string, reason: string }[]} file relative to repoDir, POSIX separators.
 */
export function packageLeaks(appDir, repoDir, names = BUNDLED_PACKAGES) {
  const pkg = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const wanted = names.filter((name) => String(deps[name] ?? "").startsWith("workspace:"));
  const roots = [];
  for (const group of ["packages"]) {
    for (const path of walkPackageJson(join(repoDir, group))) {
      const name = JSON.parse(readFileSync(path, "utf8")).name;
      if (wanted.includes(name)) roots.push(join(path, "..", "src"));
    }
  }
  const rel = (f) => relative(repoDir, f).split(sep).join("/");
  const leaks = [];
  for (const root of roots) {
    for (const file of walk(root)) {
      if (!/\.(?:m?[jt]sx?|json|css|md)$/.test(file) || /__tests__|\.test\./.test(file)) continue;
      const text = readFileSync(file, "utf8");
      const marker = INTERNAL_MARKERS.find((re) => re.test(text));
      if (marker)
        leaks.push({ file: rel(file), reason: `names the internal collection (${marker})` });
    }
  }
  return leaks;
}

// ── Style sheets (built output and the sheets of the bundled packages) ──────────────────────────────────────────────
//
//   A comment in a style sheet is text like any other: the theme layer is generated from TypeScript whose comments used
//   to name the standards by file name, and the generated sheets carried them into the docs build. The guard names the
//   documents by file name (`ui.md`, `theming.md`, `actions.json`, ...), which the fingerprints (paths and sentences) do not.

/** Internal documents and catalogues that are named whatever the folder listing says (the floor of internalDocNames). */
export const INTERNAL_DOC_NAMES = [
  "ui.md",
  "theming.md",
  "emails.md",
  "docs-frontmatter.md",
  "actions.json",
  "events.json",
  "endpoints.json",
];

/** The folders of src/internal whose file names are the standards and catalogues a style sheet might name. */
const NAMED_FOLDERS = ["standards", "api"];

/**
 * File names an internal document goes by: the fixed floor plus every file directly in src/internal/standards and
 * src/internal/api.
 * @param {string} appDir - apps/academorix/docs (absolute).
 * @returns {string[]} sorted, without duplicates.
 */
export function internalDocNames(appDir) {
  const names = new Set(INTERNAL_DOC_NAMES);
  for (const folder of NAMED_FOLDERS) {
    let entries = [];
    try {
      entries = readdirSync(join(appDir, INTERNAL_DIR, folder), { withFileTypes: true });
    } catch {
      // a checkout without the collection: the floor still applies
    }
    for (const e of entries)
      if (e.isFile() && /\.(?:md|mdx|json)$/.test(e.name)) names.add(basename(e.name));
  }
  return [...names].sort();
}

/** A matcher for `names` as file names: not the tail of a longer word, class or path segment (`.input.md` is a class). */
function nameMatcher(names) {
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\w.-])(?:${escaped.join("|")})(?![\\w-])`);
}

/**
 * The style sheets that name an internal document: by file name (see internalDocNames) or by a marker of the collection
 * (INTERNAL_MARKERS: a path inside src/internal, a catalogue).
 * @param {string[]} files - style sheet files (absolute paths).
 * @param {string[]} names - from internalDocNames.
 * @returns {{ file: string, name: string }[]} file as given, `name` the text that matched.
 */
export function cssTextLeaks(files, names) {
  const byName = nameMatcher(names);
  const leaks = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const hit =
      text.match(byName)?.[0] ?? INTERNAL_MARKERS.map((re) => text.match(re)?.[0]).find(Boolean);
    if (hit) leaks.push({ file, name: hit });
  }
  return leaks;
}

/**
 * Every style sheet of the build output (.css and .css.map) that names an internal document.
 * @param {string[]} outDirs - build output folders (absolute); missing ones are skipped.
 * @param {string[]} names - from internalDocNames.
 */
export function builtCssLeaks(outDirs, names) {
  const files = outDirs.flatMap((dir) => walk(dir)).filter((f) => /\.css(?:\.map)?$/.test(f));
  return cssTextLeaks(files, names);
}

/**
 * The style sheets of the bundled workspace packages (assets/**) that name an internal document: the committed
 * sources of what the build ships, checked without a build.
 * @param {string} appDir - apps/academorix/docs (absolute).
 * @param {string} repoDir - the repository root (absolute).
 * @param {string[]} [packages] - package names; each must be a `workspace:` dependency of the app.
 * @returns {{ file: string, name: string }[]} file relative to repoDir, POSIX separators.
 */
export function packageCssLeaks(appDir, repoDir, packages = BUNDLED_PACKAGES) {
  const pkg = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const wanted = packages.filter((name) => String(deps[name] ?? "").startsWith("workspace:"));
  const files = [];
  for (const path of walkPackageJson(join(repoDir, "packages"))) {
    if (!wanted.includes(JSON.parse(readFileSync(path, "utf8")).name)) continue;
    files.push(...walk(join(path, "..", "assets")).filter((f) => f.endsWith(".css")));
  }
  return cssTextLeaks(files, internalDocNames(appDir)).map((l) => ({
    ...l,
    file: relative(repoDir, l.file).split(sep).join("/"),
  }));
}

/** Every package.json of a workspace folder, two levels deep at most (packages/<group>/<name>/package.json). */
function walkPackageJson(dir) {
  const out = [];
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) continue;
    try {
      statSync(join(path, "package.json"));
      out.push(join(path, "package.json"));
    } catch {
      out.push(...walkPackageJson(path));
    }
  }
  return out;
}
