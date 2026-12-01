#!/usr/bin/env node
/*
 * Builds the widgets loader a host page includes (study 03 §4, canvas EmbedSnippet "Latest 1.x ·
 * Pinned 1.0.0 … comes with an integrity hash") from its source, `src/assets/embed/loader.src.js`:
 *
 *   public/embed/v1/loader.js          latest 1.x: rebuilt from the source, gets fixes by itself
 *   public/embed/v<VERSION>/loader.js  pinned: written once per version, never changed after
 *   public/embed/versions.json         { latest, versions: { "<version>": "sha384-…" } }, the
 *                                      integrity of every pinned file (the snippet's `integrity=`)
 *
 * The served file is the source without comments and blank lines (still formatted as the repo
 * formats code), behind a one-line header naming the version (no minifier, no dependency: the
 * loader is a plain classic script).
 * A pinned version whose file exists is never overwritten: a change of behaviour needs a new
 * VERSION in the source (and = WIDGET_LOADER_VERSION in @academorix/domain).
 *
 *   node scripts/build-embed.mjs          write the files
 *   node scripts/build-embed.mjs --check  fail when a written file is not what the source makes
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(root, "src", "assets", "src", "assets", "embed", "loader.src.js");
const PUBLIC = join(root, "public", "embed");

/** The version the source declares (`const VERSION = "1.0.0";`). */
export function versionOf(src) {
  const m = /const VERSION = "(\d+\.\d+\.\d+)";/.exec(src);
  if (!m) throw new Error("src/assets/embed/loader.src.js declares no VERSION");
  return m[1];
}

/**
 * The served loader: block comments and whole-line comments dropped, trailing blanks and blank
 * lines dropped. Comments never sit inside a string in the source (the strings hold words and
 * CSS, neither with `/*`), and the test parses the result as a script.
 */
export function serve(src) {
  const version = versionOf(src);
  const body = src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() && !l.trim().startsWith("//"))
    .join("\n");
  return `/* Academorix widgets loader ${version} */\n${body}\n`;
}

/** The Subresource Integrity value of a file's bytes. */
export const integrity = (text) =>
  `sha384-${createHash("sha384").update(text, "utf8").digest("base64")}`;

/** The files the source makes, given the pinned files that already exist. */
export function outputs(src, existing = {}) {
  const version = versionOf(src);
  const built = serve(src);
  const pinned = { ...existing };
  // A pinned version is written once; an existing one keeps its bytes.
  pinned[version] ??= built;
  const versions = Object.fromEntries(
    Object.keys(pinned)
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
      .map((v) => [v, integrity(pinned[v])]),
  );
  return {
    latest: built,
    pinned,
    manifest: `${JSON.stringify({ latest: version, versions }, null, 2)}\n`,
  };
}

const pinnedPath = (v) => join(PUBLIC, `v${v}`, "loader.js");

function existingPinned() {
  const out = {};
  let list = {};
  try {
    list = JSON.parse(readFileSync(join(PUBLIC, "versions.json"), "utf8")).versions ?? {};
  } catch {}
  for (const v of Object.keys(list))
    if (existsSync(pinnedPath(v))) out[v] = readFileSync(pinnedPath(v), "utf8");
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const src = readFileSync(SOURCE, "utf8");
  const out = outputs(src, existingPinned());
  const files = [
    [join(PUBLIC, "v1", "loader.js"), out.latest],
    [join(PUBLIC, "versions.json"), out.manifest],
    ...Object.entries(out.pinned).map(([v, text]) => [pinnedPath(v), text]),
  ];
  if (process.argv.includes("--check")) {
    const stale = files.filter(([p, text]) => !existsSync(p) || readFileSync(p, "utf8") !== text);
    if (stale.length) {
      console.error(
        `public/embed is out of date (${stale.map(([p]) => p.slice(root.length + 1)).join(", ")}): run node apps/sites/renderer/scripts/build-embed.mjs`,
      );
      process.exit(1);
    }
    console.log(`public/embed is current (loader ${versionOf(src)})`);
  } else {
    for (const [p, text] of files) {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, text);
    }
    console.log(`wrote public/embed (loader ${versionOf(src)}, ${out.latest.length} bytes)`);
  }
}
