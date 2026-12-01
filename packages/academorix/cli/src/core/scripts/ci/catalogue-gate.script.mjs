#!/usr/bin/env node
// Academorix file contract:
// Purpose: the catalogue gate of the Window B merge (ACA-2958 / ACA-2950, CTO 1 Dec): every catalogue file × locale × namespace of the merged tree holds at least development's entries and every development key, so a merge never ships a net loss of English keys or translations.
// Boundary: reads two trees (git refs, or a work tree for the head) and writes only the JSON report it is asked for (--json); never edits a catalogue.
// Runtime: Node 24, no dependencies (`node packages/academorix/cli/src/core/scripts/ci/catalogue-gate.script.mjs --base <development> [--head <ref> | --head-tree <dir>]`).
// Governing contract: the wb-integrate brief's BLOCKING CATALOGUE GATE; docs/adr 0085 (one i18n system; catalogues move to assets/lang/ with Window B).
//
//   node …/catalogue-gate.script.mjs --base development                       the work tree against development
//   node …/catalogue-gate.script.mjs --base <dev sha> --head <merged sha>     two commits
//   node …/catalogue-gate.script.mjs … --json <file>                          also write the full report
//   node …/catalogue-gate.script.mjs … --key-map <file>                       { "<family>": { "<old key>": "<new key>" } }: a key Window B moved counts only at its new name
//   node …/catalogue-gate.script.mjs … --root <dir>                           the git checkout to read refs from (default: this repository)
//
// A catalogue family is one set of catalogue files with the folder or file it has in each layout (development's
// first-generation paths and Window B's product paths); each tree is read at the path it holds. Per file × locale ×
// namespace the gate counts the entries (leaf strings; in a .po file, the entries with a translation) and the key set.
// It PASSES only when, for every row of the base, the head has the row, at least as many entries, and every base key
// (after the key map). A catalogue-like file (under a locales / lang / i18n / languages / desktop-strings folder) that no
// family covers fails the gate too, so a new catalogue is never skipped in silence.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The catalogue families. `paths` lists the folder (kind "dir") or file (kind "file") in each layout, Window B's first;
 * a tree is read at the first one it holds. `pointer` narrows a file to one subtree (the Expo app's `expo.locales`).
 *
 * @type {ReadonlyArray<{ id: string, kind: "dir" | "file", paths: string[], match?: RegExp, shape: "flat" | "nested" | "po" | "by-locale", pointer?: string[] }>}
 */
export const FAMILIES = [
  {
    id: "i18n",
    kind: "dir",
    paths: ["packages/figentra/i18n/assets/lang", "packages/figentra/i18n/locales"],
    match: /\.json$/,
    shape: "flat",
  },
  {
    id: "landing",
    kind: "dir",
    paths: ["apps/academorix/landing/public/i18n", "apps/web/public/i18n"],
    match: /\.json$/,
    shape: "nested",
  },
  {
    id: "console-desktop",
    kind: "dir",
    paths: [
      "apps/academorix/console/src/constants/desktop-strings",
      "apps/console/src/desktop-strings",
    ],
    match: /\.json$/,
    shape: "nested",
  },
  {
    id: "shopify-widgets",
    kind: "dir",
    paths: [
      "packages/integrations/shopify/academorix-widgets/assets/extensions/academorix-widgets/locales",
      "integrations/shopify/academorix-widgets/extensions/academorix-widgets/locales",
    ],
    match: /\.json$/,
    shape: "nested",
  },
  {
    id: "wordpress-widgets",
    kind: "dir",
    paths: [
      "packages/integrations/wordpress/src/core/academorix-widgets/languages",
      "integrations/wordpress/academorix-widgets/languages",
    ],
    match: /\.pot?$/,
    shape: "po",
  },
  {
    id: "edge-outage",
    kind: "file",
    paths: [
      "workers/platform/edge/src/functions/outage-words.json",
      "apps/edge/src/outage-words.json",
    ],
    shape: "by-locale",
  },
  {
    id: "sites-no-site",
    kind: "file",
    paths: ["apps/sites/sites/src/content/no-site/words.json", "apps/sites/no-site/words.json"],
    shape: "by-locale",
  },
  {
    id: "sites-outage",
    kind: "file",
    paths: ["apps/sites/sites/src/content/outage/words.json", "apps/sites/outage/words.json"],
    shape: "by-locale",
  },
  {
    id: "mobile-native",
    kind: "file",
    paths: ["apps/academorix/mobile/app.json", "apps/mobile/app.json"],
    shape: "by-locale",
    pointer: ["expo", "locales"],
  },
];

/** The locale codes a key path or file name can carry (the fifteen, their lower-case file spellings, Shopify's regions). */
const LOCALE =
  /^(en|ar|ru|fr|es|pt|pt-BR|pt-br|pt-PT|hi|ur|de|tr|fa|fil|bn|ml|zh|zh-Hans|zh-hans|zh-CN|zh-TW|it|ja|ko|nl|pl|sv|da|nb|fi|cs|th|vi|id|ms|en-XA|ar-XB)$/;

/** A folder name that holds catalogues; a matching file no family covers fails the gate. */
const CATALOGUE_FOLDER = /^(locales|lang|i18n|languages|desktop-strings)$/;
const CATALOGUE_FILE = /\.(json|po|pot)$/;
const NOT_A_CATALOGUE = /(^|\/)(node_modules|__tests__|fixtures)\/|^(\.agents\/skills|docs)\//;
const TOOL_FILE = /^(package|tsconfig.*|turbo|project|.*\.config)\.jsonc?$/;

/**
 * Whether a path looks like a catalogue: a .json / .po / .pot file whose folder (or, for a locale subfolder, the
 * folder above it) is named locales, lang, i18n, languages or desktop-strings; tool files (package.json, tsconfig,
 * *.config.json) and tests are not.
 *
 * @param {string} path a repo-relative path
 * @returns {boolean} true for a catalogue-like file
 */
export function catalogueLike(path) {
  if (!CATALOGUE_FILE.test(path) || NOT_A_CATALOGUE.test(path)) return false;
  const parts = path.split("/");
  if (TOOL_FILE.test(parts[parts.length - 1])) return false;
  const parent = parts[parts.length - 2] ?? "";
  const grand = parts[parts.length - 3] ?? "";
  return CATALOGUE_FOLDER.test(parent) || (CATALOGUE_FOLDER.test(grand) && LOCALE.test(parent));
}

/**
 * Flattens a JSON value into leaf entries: `[dotted path, value]`. An array is one leaf (its JSON text).
 *
 * @param {unknown} value the parsed JSON
 * @param {string[]} [path] the path so far
 * @param {Array<[string[], unknown]>} [out] the collected leaves
 * @returns {Array<[string[], unknown]>} every leaf with its path segments
 */
export function leaves(value, path = [], out = []) {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) leaves(v, [...path, k], out);
  } else {
    out.push([path, Array.isArray(value) ? JSON.stringify(value) : value]);
  }
  return out;
}

/**
 * The locale a catalogue file holds, from its path inside the family folder: `de.json`, `en/oversight.json`,
 * `en.default.schema.json`, `academorix-widgets-de_DE.po`; `*` when the file names none.
 *
 * @param {string} rel the path inside the family folder
 * @returns {string} the locale code, or `*`
 */
export function localeOfFile(rel) {
  const parts = rel.split("/");
  if (parts.length > 1 && LOCALE.test(parts[0])) return parts[0];
  const base = parts[parts.length - 1];
  if (base.endsWith(".pot")) return "template";
  const po = /-([a-z]{2,3}(?:_[A-Z]{2})?)\.po$/.exec(base);
  if (po) return po[1];
  const head = base.split(".")[0];
  return LOCALE.test(head) ? head : "*";
}

/**
 * Parses a gettext file into entries `{ key, translated }` (`msgctxt` + U+0004 + `msgid`; the header entry is skipped).
 *
 * @param {string} text the .po / .pot file
 * @returns {Array<{ key: string, translated: boolean }>} the entries
 */
export function parsePo(text) {
  const entries = [];
  let cur = null;
  let field = null;
  const str = (line) => {
    const m = /"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
    return m ? m[1] : "";
  };
  const flush = () => {
    if (cur && cur.msgid !== "") {
      const key = cur.msgctxt === undefined ? cur.msgid : `${cur.msgctxt}\u0004${cur.msgid}`;
      entries.push({ key, translated: cur.msgstr.some((s) => s !== "") });
    }
    cur = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) {
      if (line === "" && cur && cur.msgstr.length) flush();
      continue;
    }
    if (line.startsWith("msgctxt ")) {
      if (cur && cur.msgstr.length) flush();
      cur = cur ?? { msgid: "", msgstr: [] };
      cur.msgctxt = str(line);
      field = "msgctxt";
    } else if (line.startsWith("msgid_plural ")) {
      field = "msgid_plural";
    } else if (line.startsWith("msgid ")) {
      if (cur && cur.msgstr.length) flush();
      cur = cur ?? { msgid: "", msgstr: [] };
      cur.msgid = str(line);
      field = "msgid";
    } else if (line.startsWith("msgstr")) {
      cur = cur ?? { msgid: "", msgstr: [] };
      cur.msgstr.push(str(line));
      field = "msgstr";
    } else if (line.startsWith('"') && cur) {
      if (field === "msgid") cur.msgid += str(line);
      else if (field === "msgctxt") cur.msgctxt += str(line);
      else if (field === "msgstr") cur.msgstr[cur.msgstr.length - 1] += str(line);
    }
  }
  flush();
  return entries;
}

/**
 * Measures one catalogue file: rows keyed `locale \t namespace`, each `{ entries, keys }`.
 *
 * @param {{ shape: string, pointer?: string[] }} family the family
 * @param {string} rel the path inside the family folder (the file name for a file family)
 * @param {string} text the file's text
 * @returns {Map<string, { locale: string, namespace: string, entries: number, keys: Set<string> }>} the rows
 */
export function measureFile(family, rel, text) {
  const rows = new Map();
  const add = (locale, namespace, key, counts) => {
    const id = `${locale}\t${namespace}`;
    if (!rows.has(id)) rows.set(id, { locale, namespace, entries: 0, keys: new Set() });
    const row = rows.get(id);
    row.keys.add(key);
    if (counts) row.entries += 1;
  };
  if (family.shape === "po") {
    const locale = localeOfFile(rel);
    const template = locale === "template";
    for (const e of parsePo(text)) add(locale, "po", e.key, template || e.translated);
    return rows;
  }
  let value = JSON.parse(text);
  for (const k of family.pointer ?? []) value = value?.[k];
  if (value === undefined) return rows;
  if (family.shape === "by-locale") {
    for (const [path, v] of leaves(value)) {
      const at = path.findIndex((p) => LOCALE.test(p));
      const locale = at < 0 ? "*" : path[at];
      const key = path.filter((_, i) => i !== at).join(".");
      add(locale, key.split(".")[0] || "(root)", key, typeof v === "string" ? v !== "" : true);
    }
    return rows;
  }
  const locale = localeOfFile(rel);
  for (const [path, v] of leaves(value)) {
    const key = path.join(".");
    const namespace = family.shape === "flat" ? key.split(".")[0] : (path[0] ?? "(root)");
    add(locale, namespace, key, typeof v === "string" ? v !== "" : true);
  }
  return rows;
}

/** A tree to read: a git ref in `root`, or a work tree (tracked and untracked, ignored files left out). */
function treeSource({ root, ref, tree }) {
  if (tree) {
    const files = execFileSync("git", ["-C", tree, "ls-files", "-co", "--exclude-standard", "-z"], {
      maxBuffer: 1 << 30,
    })
      .toString("utf8")
      .split("\0")
      .filter(Boolean);
    const sha = execFileSync("git", ["-C", tree, "rev-parse", "HEAD"]).toString().trim();
    return {
      label: `work tree ${tree} (HEAD ${sha})`,
      sha,
      files,
      read: (p) => readFileSync(join(tree, p), "utf8"),
    };
  }
  const sha = execFileSync("git", ["-C", root, "rev-parse", "--verify", `${ref}^{commit}`])
    .toString()
    .trim();
  const files = execFileSync("git", ["-C", root, "ls-tree", "-r", "--name-only", "-z", sha], {
    maxBuffer: 1 << 30,
  })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  return {
    label: `${ref} (${sha})`,
    sha,
    files,
    read: (p) =>
      execFileSync("git", ["-C", root, "show", `${sha}:${p}`], { maxBuffer: 1 << 30 }).toString(
        "utf8",
      ),
  };
}

/**
 * Measures every family in a tree.
 *
 * @param {{ files: string[], read: (path: string) => string }} src the tree
 * @returns {{ rows: Map<string, object>, located: Record<string, string | null>, covered: Set<string>, uncovered: string[] }} rows keyed `family \t file \t locale \t namespace`
 */
export function measureTree(src) {
  const all = new Set(src.files);
  const rows = new Map();
  const located = {};
  const covered = new Set();
  for (const fam of FAMILIES) {
    let at = null;
    let files = [];
    for (const p of fam.paths) {
      if (fam.kind === "file" ? all.has(p) : src.files.some((f) => f.startsWith(`${p}/`))) {
        at = p;
        break;
      }
    }
    located[fam.id] = at;
    if (at === null) continue;
    if (fam.kind === "file") files = [[at, at.split("/").pop()]];
    else
      files = src.files
        .filter((f) => f.startsWith(`${at}/`) && fam.match.test(f))
        .map((f) => [f, f.slice(at.length + 1)]);
    for (const [path, rel] of files) {
      covered.add(path);
      for (const row of measureFile(fam, rel, src.read(path)).values())
        rows.set([fam.id, rel, row.locale, row.namespace].join("\t"), {
          family: fam.id,
          file: rel,
          path,
          ...row,
        });
    }
  }
  // a package's own root files (packages/figentra/i18n/legal-detector.json beside its package.json) are tool data
  const packageRoot = (f) => all.has(`${f.slice(0, f.lastIndexOf("/"))}/package.json`);
  const uncovered = src.files.filter((f) => catalogueLike(f) && !covered.has(f) && !packageRoot(f));
  return { rows, located, covered, uncovered };
}

/**
 * Compares the head with the base, row by row (see the header for the rule).
 *
 * @param {ReturnType<typeof measureTree>} base development's measurement
 * @param {ReturnType<typeof measureTree>} head the merged tree's measurement
 * @param {{ keyMap?: Record<string, Record<string, string>>, samples?: number }} [options] the key map and the sample size
 * @returns {{ verdict: "PASS" | "FAIL", rows: object[], summary: object }} the report body
 */
export function compare(base, head, { keyMap = {}, samples = 10 } = {}) {
  const headKeys = new Map();
  for (const r of head.rows.values()) {
    const id = `${r.family}\t${r.file}\t${r.locale}`;
    if (!headKeys.has(id)) headKeys.set(id, new Set());
    for (const k of r.keys) headKeys.get(id).add(k);
  }
  const out = [];
  let failed = 0;
  let before = 0;
  let after = 0;
  let missingTotal = 0;
  for (const [id, b] of base.rows) {
    const h = head.rows.get(id);
    const moved = keyMap[b.family] ?? {};
    const pool = headKeys.get(`${b.family}\t${b.file}\t${b.locale}`) ?? new Set();
    const missing = [...b.keys].filter(
      (k) => !(h?.keys.has(k) || (moved[k] !== undefined && pool.has(moved[k]))),
    );
    const entriesAfter = h?.entries ?? 0;
    const pass = h !== undefined && entriesAfter >= b.entries && missing.length === 0;
    if (!pass) failed += 1;
    before += b.entries;
    after += entriesAfter;
    missingTotal += missing.length;
    out.push({
      family: b.family,
      file: b.file,
      locale: b.locale,
      namespace: b.namespace,
      basePath: b.path,
      headPath: h?.path ?? null,
      before: b.entries,
      after: entriesAfter,
      missing: missing.length,
      missingSample: missing.slice(0, samples),
      added: h ? [...h.keys].filter((k) => !b.keys.has(k)).length : 0,
      verdict: pass ? "PASS" : "FAIL",
    });
  }
  const verdict =
    failed === 0 && head.uncovered.length === 0 && base.uncovered.length === 0 ? "PASS" : "FAIL";
  return {
    verdict,
    rows: out,
    summary: {
      rows: out.length,
      failedRows: failed,
      files: new Set(out.map((r) => `${r.family}\t${r.file}`)).size,
      entriesBefore: before,
      entriesAfter: after,
      missingKeys: missingTotal,
      headOnlyRows: [...head.rows.keys()].filter((k) => !base.rows.has(k)).length,
    },
  };
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const key = a.slice(2);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`--${key} needs a value`);
    o[key] = value;
    i += 1;
  }
  return o;
}

/** Runs the gate from the command line; returns the exit code (0 PASS, 1 FAIL, 2 bad arguments). */
export function main(argv = process.argv.slice(2)) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(`catalogue gate: ${e.message}`);
    return 2;
  }
  if (!o.base) {
    console.error("catalogue gate: name the development side with --base <ref>");
    return 2;
  }
  const root = resolve(
    o.root ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../.."),
  );
  const baseSrc = treeSource({ root, ref: o.base });
  const headSrc = o.head
    ? treeSource({ root, ref: o.head })
    : treeSource({ tree: resolve(o["head-tree"] ?? root) });
  const keyMap = o["key-map"] ? JSON.parse(readFileSync(resolve(o["key-map"]), "utf8")) : {};
  const base = measureTree(baseSrc);
  const head = measureTree(headSrc);
  const result = compare(base, head, { keyMap, samples: Number(o.samples ?? 10) });
  const report = {
    gate: "catalogue",
    rule: "every base file × locale × namespace: head entries ≥ base entries and every base key present (after the key map); no uncovered catalogue file",
    base: {
      tree: baseSrc.label,
      sha: baseSrc.sha,
      located: base.located,
      uncovered: base.uncovered,
    },
    head: {
      tree: headSrc.label,
      sha: headSrc.sha,
      located: head.located,
      uncovered: head.uncovered,
    },
    keyMap: {
      source: o["key-map"] ?? null,
      moves: Object.values(keyMap).reduce((n, m) => n + Object.keys(m).length, 0),
    },
    verdict: result.verdict,
    summary: result.summary,
    rows: result.rows,
  };
  if (o.json) writeFileSync(resolve(o.json), `${JSON.stringify(report, null, 2)}\n`);
  for (const r of result.rows.filter((x) => x.verdict === "FAIL").slice(0, 40))
    console.log(
      `FAIL ${r.family} ${r.file} ${r.locale} ${r.namespace}: ${r.before} -> ${r.after}, ${r.missing} missing (${r.missingSample.slice(0, 3).join(", ")})`,
    );
  for (const f of [...base.uncovered, ...head.uncovered])
    console.log(`FAIL uncovered catalogue file: ${f}`);
  const s = result.summary;
  console.log(
    `catalogue gate ${result.verdict}: ${s.files} files, ${s.rows} rows (${s.failedRows} failing), entries ${s.entriesBefore} -> ${s.entriesAfter}, ${s.missingKeys} development keys missing`,
  );
  return result.verdict === "PASS" ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main();
