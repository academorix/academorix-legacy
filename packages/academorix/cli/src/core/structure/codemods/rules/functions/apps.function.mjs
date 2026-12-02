// Academorix file contract:
// Purpose: the app-side rewrite rule of the shared move tool (codemods/move.mjs): for a plan whose moves are app folders
//   (apps/<old> -> apps/<new>), the old path named as a string (workflows, scripts, configs, YAML, JSON, ignore lists, prose a
//   tool or a developer follows) and the old package name (@academorix/<old>: package.json, pnpm filters, turbo filters,
//   manifests, changesets), the placement table and the generated product map and measures that name an app, and the formatter.
// Boundary: whole app folders only (a plan move whose from and to are both apps/<name>); never edits the lockfile (the window runner
//   regenerates it), third-party skill texts (.agents/skills), records (the ADRs at docs/adr or apps/docs/src/internal/adr, plans, history, specs, releases, dated files),
//   move plans and rules; a path or a package name only, never a host, worker, cookie, environment or debt-id name; dry run
//   prints every file and line it would change and writes nothing.
// Runtime: node
// Governing contract: the reorganising plan (handover/REORGANISING-PLAN.md) section 1.9 and the agreement of product-boundaries
//   and platform-foundations on handover/state-2026-11-18/product-boundaries.md
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { PATH_REGISTRIES } from "../../../functions/stale-paths.function.mjs";
import { isFrozenRecordPath } from "../../../functions/migration-record.function.mjs";

const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A whole-unit move: an app or worker folder to its new folder (`apps/<old>` to `apps/<new>`, to `apps/<product>/<name>`, to `workers/<product>/<name>` or to `packages/<scope>/<name>`). */
export const isApp = (m) =>
  /^(?:apps|workers)\/[^/]+$/.test(m.from) &&
  /^(?:apps|workers|packages)\/[^/]+(?:\/[^/]+)?$/.test(m.to);

// Files that name a moved app on purpose, are regenerated, or are not ours to edit.
const GENERATED = new Set([".generated/product-map.json"]);
const LIVE_DOCS =
  /^docs\/(standards|runbooks|policies|api|blueprints|integrations|product\/sales)\//;
// Record homes inside the docs tree (the docs-homes plan, window B WB-6): left alone even under a live home.
const RECORD_DOCS = /^docs\/(history|product\/design|policies\/legal)\//;
// The ADRs at their home since the docs move (ACA-2841, no root docs/ folder): records there as under docs/adr.
const ADR_HOME = /^apps\/docs\/src\/internal\/adr\//;
/** True for a file the rule leaves alone. */
const CODEMOD_FILES =
  /^packages\/academorix\/cli\/(?:src\/(?:scripts|core|config)\/(?:structure|codemod)\/codemods\/|__tests__\/(?:structure|codemod)\/)/;

// The apps layout names the old path of every fixup on purpose (it is the text a fixup looks for), so a move never rewrites it.
const APPS_LAYOUT = "packages/academorix/cli/src/config/structure/apps-layout.json";
// The products pass names every old path as the `from` of a placement: it is the map of the move, never moved by it.
const APPS_PRODUCTS = "packages/academorix/cli/src/config/structure/apps-products.json";

/**
 * The homes of the internal documents once the root docs/ is gone (owner rule a), before and after the products pass places the
 * help site in its product folder: a path there is judged as the docs/ path it replaced, so a replay never edits a moved record.
 */
const INTERNAL_DOCS = ["apps/docs/src/internal/", "apps/academorix/docs/src/internal/"];

export function skipFile(f) {
  if (isFrozenRecordPath(f)) return true; // an applied migration or a legal record is never rewritten
  const home = INTERNAL_DOCS.find((h) => f.startsWith(h));
  if (home) return skipFile(`docs/${f.slice(home.length)}`);
  if (f === "pnpm-lock.yaml" || GENERATED.has(f)) return true; // the lockfile and the product map are made again
  if (f === APPS_LAYOUT || f === APPS_PRODUCTS) return true; // the fixups and rules of `structure apps` name the old paths on purpose
  if (PATH_REGISTRIES.includes(f)) return true; // the stale-path registries (the owner moves among them) name the old paths on purpose
  if (f.startsWith("tools/scripts/codemods/") || CODEMOD_FILES.test(f)) return true; // plans, rules and their tests name the old paths on purpose
  if (f.startsWith(".agents/skills/")) return true; // third-party skill texts use `apps/web` as a generic example
  if (ADR_HOME.test(f)) return true; // the architecture decision records are records
  if (f.startsWith("docs/")) {
    if (/\d{4}-\d{2}-\d{2}/.test(f)) return true; // a dated file is a record
    return RECORD_DOCS.test(f) || !(/^docs\/[^/]+\.md$/.test(f) || LIVE_DOCS.test(f)); // adr, plans, history, specs, releases are records
  }
  return false;
}

/**
 * The renames of a plan: `{ oldDir, newDir, oldName, newName }`. A package name is renamed only when it follows the
 * convention `@academorix/<folder>` (a name that does not is kept and listed in `notes`). `readJson(dir)` reads the
 * app's package.json (at the old folder in a dry run, at the new one after the move).
 */
export function renamesOf(moves, readJson) {
  const notes = [];
  const renames = moves.filter(isApp).map(({ from, to }) => {
    const oldBase = posix.basename(from);
    const newBase = posix.basename(to);
    // a package keeps its name when the unit is placed in a product or scope folder (the folder name and the layer may change, the package does not)
    const sameLayer = posix.dirname(from) === posix.dirname(to);
    let name = null;
    try {
      name = readJson(from)?.name ?? null;
    } catch {}
    const conventional = name === `@academorix/${oldBase}`;
    if (name && !conventional)
      notes.push(`${from}: package name ${name} does not follow @academorix/${oldBase}; kept`);
    if (!name) notes.push(`${from}: no package.json name found; paths only`);
    return {
      oldDir: from,
      newDir: to,
      oldName: conventional && sameLayer ? name : null,
      newName: conventional && sameLayer ? `@academorix/${newBase}` : null,
    };
  });
  return { renames, notes };
}

/** One regular expression per rename, for paths and (when there is one) for the package name. */
function compile(renames) {
  const pairs = [];
  for (const r of renames) {
    // `apps/<old>` as a path: not the tail of another word (`myapps/x`), not a longer name (`apps/web-ui`, `apps/website`).
    // A new folder that starts with the old one (`apps/sites` to `apps/sites/sites`) is not rewritten again: running the rule twice changes nothing.
    const grown = r.newDir.startsWith(`${r.oldDir}/`) ? r.newDir.slice(r.oldDir.length) : null;
    pairs.push([
      new RegExp(
        `(?<![\\w@-])${escapeRe(r.oldDir)}(?![\\w-])${grown ? `(?!${escapeRe(grown)}(?![\\w-]))` : ""}`,
        "g",
      ),
      r.newDir,
    ]);
    // A path built from segments: `path.join(root, "apps", "web")` (a unit placed in a product folder gains the folder's segments).
    const oldSegs = r.oldDir.split("/");
    const newSegs = r.newDir.split("/");
    pairs.push([
      // (no back-references: the expressions are joined into one git grep pattern, which numbers the groups together)
      new RegExp(
        `(["'])${escapeRe(oldSegs[0])}(["'])(\\s*,\\s*)(["'])${escapeRe(oldSegs[1])}(["'])${grown ? `(?!\\s*,\\s*["']${escapeRe(newSegs[2])}["'])` : ""}`,
        "g",
      ),
      `$1${newSegs[0]}$2$3$4${newSegs[1]}$5${newSegs
        .slice(2)
        .map((seg) => `$3$4${seg}$5`)
        .join("")}`,
    ]);
    // `@academorix/<old>` as a package name (`@academorix/web#build`, `"@academorix/web":`, `--filter @academorix/web`).
    if (r.oldName)
      pairs.push([new RegExp(`(?<![\\w@/.-])${escapeRe(r.oldName)}(?![\\w-])`, "g"), r.newName]);
  }
  return pairs;
}

/** The text with every moved app's path and package name rewritten. Pure. */
export function rewriteText(text, renames) {
  let out = text;
  for (const [re, to] of compile(renames)) out = out.replace(re, to);
  return /apps\/\$\{?\w/.test(out) ? rewriteWordLists(out, renames) : out;
}

/**
 * A shell script that builds the path from a loop word (`cd "$root/apps/$app"` with `for app in web sites console` or
 * `apps=(console web)`) names the folder as a bare word in the list: only in a file that has such a path, only the words of
 * `for … in …` and `apps=(…)` lists. A `case` label or a usage word (`[console|web|all]`) is a target of the script's own
 * command line and keeps its name.
 */
function rewriteWordLists(text, renames) {
  const to = new Map(renames.map((r) => [posix.basename(r.oldDir), posix.basename(r.newDir)]));
  const words = (list) =>
    list
      .split(/(\s+)/)
      .map((w) => to.get(w) ?? w)
      .join("");
  return text
    .replace(/^(\s*for \w+ in )([^;\n]*)/gm, (m, head, list) => head + words(list))
    .replace(/\bapps=\(([^)\n]*)\)/g, (m, list) => `apps=(${words(list)})`);
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// JSON whose KEYS name an app (cast baseline, measures, the placement table, package.json dependencies): the keys are
// rewritten and a table that was sorted stays sorted, so the diff is the renamed entries and nothing else.
const FORMATTED_AFTER = new Set([
  "packages/academorix/cli/src/config/structure/product-units.json",
]); // inline arrays: oxfmt puts them back

/**
 * `{ text, edits }`: the JSON text with every key and string rewritten, or null when the file is not JSON that this can
 * write back byte for byte (comments, inline arrays): the caller then uses the plain text rewrite.
 */
export function rewriteJson(text, renames, file = "") {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  const indent = /^\n( +)\S/.exec(text.slice(text.indexOf("\n")))?.[1]?.length ?? 2;
  const tail = text.endsWith("\n") ? "\n" : "";
  if (JSON.stringify(doc, null, indent) + tail !== text && !FORMATTED_AFTER.has(file)) return null;
  const edits = [];
  const walk = (v) => {
    if (typeof v === "string") {
      const n = rewriteText(v, renames);
      if (n !== v) edits.push(`value ${v}  ->  ${n}`);
      return n;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const keys = Object.keys(v);
      const sorted = keys.every((k, i) => i === 0 || keys[i - 1] < k);
      const entries = keys.map((k) => {
        const n = rewriteText(k, renames);
        if (n !== k) edits.push(`key ${k}  ->  ${n}`);
        return [n, walk(v[k])];
      });
      if (sorted) entries.sort((a, b) => byCodePoint(a[0], b[0]));
      return Object.fromEntries(entries);
    }
    return v;
  };
  const next = walk(doc);
  return { text: JSON.stringify(next, null, indent) + tail, edits };
}

/** The lines that differ, as `{ line, was, now }` with a short window around the first change. */
export function changedLines(before, text) {
  const a = before.split("\n");
  const b = text.split("\n");
  const out = [];
  const cut = (s, i) => s.slice(Math.max(0, i - 50), i + 110).trim();
  b.forEach((now, i) => {
    if (now === a[i]) return;
    let k = 0;
    while (k < now.length && now[k] === a[i]?.[k]) k++;
    out.push({ line: i + 1, was: cut(a[i] ?? "", k), now: cut(now, k) });
  });
  return out;
}

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

export async function after({ root, dry, moves, changed = [] }) {
  const appMoves = moves.filter(isApp);
  if (!appMoves.length) return;
  // The file at its place now: the old folder in a dry run (nothing moved), the new one after the move.
  const here = (dir) => resolve(root, dry ? dir : appMoves.find((m) => m.from === dir).to);
  const { renames, notes } = renamesOf(appMoves, (dir) =>
    JSON.parse(readFileSync(resolve(here(dir), "package.json"), "utf8")),
  );
  for (const n of notes) console.log(`  note: ${n}`);
  // (plus `apps/$app`: a script that builds the path from a loop word names the folder in its list)
  const pattern = [...compile(renames).map(([re]) => re.source), "apps/\\$\\{?\\w"].join("|");
  // Prefilter with git (fast, binary files skipped), then check each file with the exact expressions.
  let listed = "";
  try {
    listed = git(root, "grep", "-IlzP", "-e", pattern, "--", ".");
  } catch {} // exit 1 = nothing found
  const touched = new Set(changed); // what the core pass rewrote is formatted too
  const report = [];
  for (const f of listed.split("\0").filter(Boolean)) {
    if (skipFile(f)) continue;
    const path = resolve(root, f);
    const text = readFileSync(path, "utf8");
    const json = f.endsWith(".json") ? rewriteJson(text, renames, f) : null;
    const next = json ? json.text : rewriteText(text, renames);
    if (next === text) continue;
    touched.add(f);
    if (dry) {
      if (json) for (const e of json.edits) report.push(`    ${f}  ${e}`);
      else
        for (const l of changedLines(text, next))
          report.push(`    ${f}:${l.line}  ${l.was}  ->  ${l.now}`);
    } else writeFileSync(path, next);
  }
  // The placement table (packages/academorix/cli/src/config/structure/product-units.json) and the two per-folder tables (.generated/cast-baseline.json,
  // docs/api/measures.json) are re-keyed by the pass above. The product map is generated from the tree and the placement
  // table, so its own tool makes it again (after the table), never a hand edit.
  const regen = [
    [
      ".generated/product-map.json",
      "packages/academorix/cli/src/core/scripts/structure/product-map.script.mjs",
    ],
  ];
  for (const [file, tool] of regen) {
    if (!existsSync(resolve(root, file)) || !existsSync(resolve(root, tool))) continue;
    if (dry) console.log(`  regenerated by ${tool} (not simulated): ${file}`);
    else
      try {
        execFileSync("node", [tool], { cwd: root, stdio: "ignore", maxBuffer: 1 << 28 });
        touched.add(file);
      } catch {
        console.log(`  ${tool} failed: run it by hand to make ${file} again`);
      }
  }
  if (dry) {
    const files = new Set(report.map((r) => r.trim().split(/:\d+  |  (?:key|value) /)[0]));
    console.log(
      `apps rule: would rewrite ${files.size} more file(s) by string, ${report.length} line(s) or entries`,
    );
    for (const r of report) console.log(r);
  }
  console.log(
    "  lockfile: not edited; the window runner regenerates it (pnpm install --lockfile-only --offline --ignore-scripts)",
  );
  // The repository's formatter on what was rewritten (an import path may change its sort position).
  const formatter = resolve(root, "node_modules/.bin/oxfmt");
  const list = [...touched].filter((f) => /\.(ts|tsx|mjs|js|json)$/.test(f) && !GENERATED.has(f));
  if (!dry && existsSync(formatter))
    for (let i = 0; i < list.length; i += 100)
      try {
        execFileSync(formatter, ["-c", ".oxfmtrc.jsonc", ...list.slice(i, i + 100)], {
          cwd: root,
          stdio: ["ignore", "ignore", "pipe"],
        });
      } catch (e) {
        // A batch whose files are all in the formatter's ignore list (generated files) is not a failure.
        if (!String(e.stderr).includes("Expected at least one target file"))
          console.log(
            "  formatter reported files it could not format: run oxfmt before committing",
          );
      }
}
