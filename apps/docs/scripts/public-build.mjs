// Academorix file contract:
// Purpose: finds the internal documents (src/internal: runbooks, security, policies, DPIAs, specs, standards) in the Help Centre's build output.
// Boundary: plain Node, no dependencies, reads files and writes nothing; shared by scripts/check-public-build.mjs (run after `next build`) and __tests__/public-build.test.mjs.
// Runtime: node
// Governing contract: .generated/structure/docs.json
//
//   fingerprints  per internal document: its path and up to three of its own sentences, made comparable with rendered
//                 output (words only, lower case); a sentence that also appears in the public articles or the site's
//                 code is shared on purpose and is not a fingerprint
//   scanOutput    every text file of the build output, made comparable the same way, searched for each fingerprint
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";

/** The internal collection, relative to apps/docs. */
export const INTERNAL_DIR = "src/internal";

/** Folders of the app the check reads as "public": the articles and the code that renders them (src minus src/internal). */
export const PUBLIC_DIRS = ["content", "app", "components", "lib", "src"];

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
 * @param {string} appDir - apps/docs (absolute).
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
