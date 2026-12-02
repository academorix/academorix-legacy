#!/usr/bin/env node
// Academorix file contract:
// Purpose: the window B path map (ACA-694): every old path -> new path of the window, unit- and file-level, composed from
//   the phase reports (window-b/phases/wb-*/map.tsv, in phase order) and checked against git's own rename detection
//   (`git diff -M100% --name-status <base>`), the source of truth. Writes move-plans/window-b-pathmap.json, which
//   recut.mjs replays on branches cut before the window. `--self-test` replays the map on the base tree and proves the
//   result has the same file list as the tree it was made from.
// Boundary: reads git and the phase reports; writes only the --out file (and nothing with --check / --self-test).
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md section 9 (moves are scripts), ADR 0072
//
//   node packages/academorix/cli/bin/academorix.mjs structure pathmap --base <sha> [--phases-dir <dir>] [--phase WB-n=<map.tsv> ...]
//        [--out packages/academorix/cli/src/config/structure/codemods/move-plans/window-b-pathmap.json] [--check] [--self-test]
//
// A phase report (map.tsv) has a header `kind<TAB>old<TAB>new<TAB>note` and one line per move. A unit line moves a folder or a file and
// everything under it; a file line moves one file (a split folder lists its files). Lines starting with # are comments.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../../..");
export const DEFAULT_OUT =
  "packages/academorix/cli/src/config/structure/codemods/move-plans/window-b-pathmap.json";
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 30 });

/**
 * `{ units: [{from,to}], files: Map(old -> new) }` of one phase report's text. The columns come from a header line
 * (`kind  old  new  note`, the window's report format); without one, a first column of unit|file is the kind, else the
 * columns are `old  new  kind`.
 */
export function parseTsv(text) {
  const units = [];
  const files = new Map();
  let cols = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (!line || line.startsWith("#")) continue;
    const cells = line.split("\t");
    if (!cols && cells.includes("old") && cells.includes("new")) {
      cols = {
        kind: cells.indexOf("kind"),
        old: cells.indexOf("old"),
        new: cells.indexOf("new"),
        state: cells.indexOf("state"),
      };
      continue;
    }
    // A report with a state column (WB-4: applied | planned) moves only its applied rows.
    if (cols && cols.state !== -1 && cells[cols.state] !== "applied") continue;
    const c =
      cols ??
      (["unit", "file"].includes(cells[0])
        ? { kind: 0, old: 1, new: 2 }
        : { kind: 2, old: 0, new: 1 });
    const from = cells[c.old];
    const to = cells[c.new];
    const kind = c.kind === -1 ? "file" : (cells[c.kind] ?? "file");
    if (!from || !to) continue;
    if (kind === "unit") units.push({ from: from.replace(/\/$/, ""), to: to.replace(/\/$/, "") });
    else files.set(from, to);
  }
  return { units, files };
}

/** A path through one phase: its file line, else the longest unit that holds it, else unchanged. */
export function mapThrough(phase, p) {
  if (phase.files.has(p)) return phase.files.get(p);
  let best = null;
  for (const u of phase.units)
    if ((p === u.from || p.startsWith(`${u.from}/`)) && (!best || u.from.length > best.from.length))
      best = u;
  return best ? best.to + p.slice(best.from.length) : p;
}

/** A path through every phase, in order. */
export const mapAll = (phases, p) => phases.reduce((acc, ph) => mapThrough(ph.map, acc), p);

/** `{ renames: Map(old -> new), added: [], deleted: [], modified: [] }` from `git diff --name-status` output. */
export function parseNameStatus(text) {
  const renames = new Map();
  const added = [];
  const deleted = [];
  const modified = [];
  for (const line of text.split("\n").filter(Boolean)) {
    const [st, a, b] = line.split("\t");
    if (st.startsWith("R")) renames.set(a, b);
    else if (st === "A") added.push(a);
    else if (st === "D") deleted.push(a);
    else modified.push(a);
  }
  return { renames, added, deleted, modified };
}

/** The phase reports: `--phase WB-n=path` pairs, else every phases-dir/WB-*\/map.tsv, in phase order. */
export function loadPhases({ phasesDir, phaseArgs = [] }) {
  const list = [];
  for (const a of phaseArgs) {
    const [id, path] = a.split("=");
    list.push({ id, path });
  }
  if (!list.length && phasesDir && existsSync(phasesDir))
    for (const d of readdirSync(phasesDir).filter((x) => /^wb-\d+$/i.test(x))) {
      const path = join(phasesDir, d, "map.tsv");
      if (existsSync(path)) list.push({ id: d, path });
    }
  list.sort((x, y) => Number(x.id.split("-")[1]) - Number(y.id.split("-")[1]));
  return list.map((p) => ({ ...p, map: parseTsv(readFileSync(p.path, "utf8")) }));
}

/** What changed since the base: the index when it differs from HEAD (an uncommitted run), else HEAD. */
function diffSinceBase(base, similarity) {
  const staged = git("diff", "--cached", "--name-only").trim() !== "";
  const diffArgs = ["diff", `-M${similarity}`, "-l100000", "--name-status"];
  return staged ? git(...diffArgs, "--cached", base) : git(...diffArgs, base, "HEAD");
}

export function build({ base, phases, out = DEFAULT_OUT }) {
  const exact = parseNameStatus(diffSinceBase(base, "100%"));
  // Renamed and then edited (a link rewritten) in a committed run: found at git's default similarity.
  const loose = parseNameStatus(diffSinceBase(base, "50%"));
  const files = {};
  const problems = [];
  const sources = { r100: 0, similar: 0 };
  for (const [a, b] of exact.renames) {
    files[a] = b;
    sources.r100++;
  }
  const exactDeleted = new Set(exact.deleted);
  const exactAdded = new Set(exact.added);
  for (const [a, b] of loose.renames)
    if (!(a in files) && exactDeleted.has(a) && exactAdded.has(b)) {
      files[a] = b;
      sources.similar++;
    }
  // git pairs files with the same content arbitrarily: two identical base files a1, a2 that git renamed crosswise to
  // what the reports say (git a1 -> b2 and a2 -> b1, the reports a1 -> b1 and a2 -> b2) are put the reports' way.
  const blob = (p) => {
    try {
      return git("rev-parse", `${base}:${p}`).trim();
    } catch {
      return null;
    }
  };
  const byTarget = new Map(Object.entries(files).map(([a, b]) => [b, a]));
  if (phases.length)
    for (const [a1, b2] of Object.entries(files)) {
      const b1 = mapAll(phases, a1);
      const a2 = byTarget.get(b1);
      if (b1 === b2 || !a2 || a2 === a1 || files[a2] !== b1 || mapAll(phases, a2) !== b2) continue;
      if (blob(a1) && blob(a1) === blob(a2)) {
        files[a1] = b1;
        files[a2] = b2;
        byTarget.set(b1, a1);
        byTarget.set(b2, a2);
        sources.sameContentSwaps = (sources.sameContentSwaps ?? 0) + 1;
      }
    }
  const renamedTo = new Set(Object.values(files));
  const added = exact.added.filter((p) => !renamedTo.has(p));
  const deleted = exact.deleted.filter((p) => !(p in files));
  const deletedSet = new Set(deleted);
  if (!added.includes(out)) added.push(out);
  // Every git rename must be what the phase reports say, and every report line must be a git rename.
  for (const [a, b] of Object.entries(files)) {
    const want = mapAll(phases, a);
    if (phases.length && want !== b)
      problems.push(`git renames ${a} -> ${b}; the reports say ${want}`);
  }
  const baseFiles = git("ls-tree", "-r", "--name-only", base).split("\n").filter(Boolean);
  for (const f of baseFiles) {
    const want = mapAll(phases, f);
    if (want !== f && files[f] !== want && !deletedSet.has(f))
      problems.push(`the reports move ${f} -> ${want}; git does not`);
  }
  const units = [];
  for (const ph of phases) for (const u of ph.map.units) units.push({ ...u, phase: ph.id });
  // File lines only where the unit lines do not already say it (a split folder, a single file): the map stays small
  // and names no file the units carry (a guard may forbid naming a folder's files outside its owners).
  const sorted = Object.fromEntries(
    Object.entries(files)
      .filter(([a, b]) => unitMap(units, a) !== b)
      .sort(([x], [y]) => (x < y ? -1 : 1)),
  );
  const doc = {
    note: "Window B path map (ACA-694): every old path -> new path (a file line where one exists, else the longest unit line that holds it, else unchanged), made by packages/academorix/cli/src/core/scripts/structure/codemods/pathmap.script.mjs from the phase reports and `git diff -M100% --name-status <base>`. recut.mjs replays it on a branch cut before the window. Do not edit by hand.",
    base,
    phases: phases.map((p) => p.id),
    rules: readdirSync(join(ROOT, "tools/scripts/codemods/rules"))
      .filter((f) => f.endsWith(".mjs") && !f.includes(".test."))
      .map((f) => f.slice(0, -4))
      .sort(),
    units,
    files: sorted,
    added: added.sort(),
    deleted: deleted.sort(),
  };
  return { doc, problems, sources };
}

/** The base tree's file list with the map applied, beside the final tree's. */
export function selfTest(doc) {
  const baseFiles = git("ls-tree", "-r", "--name-only", doc.base).split("\n").filter(Boolean);
  const del = new Set(doc.deleted);
  const replay = new Set(
    baseFiles.filter((f) => !del.has(f)).map((f) => doc.files[f] ?? unitMap(doc.units, f)),
  );
  for (const a of doc.added) replay.add(a);
  const final = new Set(git("ls-files").split("\n").filter(Boolean));
  const onlyReplay = [...replay].filter((f) => !final.has(f));
  const onlyFinal = [...final].filter((f) => !replay.has(f));
  return {
    equal: !onlyReplay.length && !onlyFinal.length,
    onlyReplay,
    onlyFinal,
    count: final.size,
  };
}

/**
 * A path through the map's units, phase after phase (each phase: the longest unit that holds the path), for the files
 * the file lines do not name.
 */
export function unitMap(units, p) {
  let cur = p;
  for (const phase of new Set(units.map((u) => u.phase ?? ""))) {
    let best = null;
    for (const u of units)
      if (
        (u.phase ?? "") === phase &&
        (cur === u.from || cur.startsWith(`${u.from}/`)) &&
        (!best || u.from.length > best.from.length)
      )
        best = u;
    if (best) cur = best.to + cur.slice(best.from.length);
  }
  return cur;
}

function args(argv) {
  const o = { phaseArgs: [], out: DEFAULT_OUT, check: false, selfTest: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") o.base = argv[++i];
    else if (a === "--phases-dir") o.phasesDir = argv[++i];
    else if (a === "--phase") o.phaseArgs.push(argv[++i]);
    else if (a === "--out") o.out = argv[++i];
    else if (a === "--check") o.check = true;
    else if (a === "--self-test") o.selfTest = true;
  }
  return o;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = args(process.argv.slice(2));
  if (o.selfTest && !o.base) {
    const doc = JSON.parse(readFileSync(resolve(ROOT, o.out), "utf8"));
    const r = selfTest(doc);
    console.log(
      `path map self-test: replaying ${o.out} on ${doc.base} gives ${r.equal ? "the same" : "a DIFFERENT"} file list (${r.count} files)`,
    );
    for (const f of r.onlyReplay.slice(0, 20)) console.log(`  only in the replay: ${f}`);
    for (const f of r.onlyFinal.slice(0, 20)) console.log(`  only in the tree:   ${f}`);
    process.exit(r.equal ? 0 : 1);
  }
  if (!o.base) {
    console.error(
      "usage: pathmap.mjs --base <sha> [--phases-dir <dir>] [--phase WB-n=<tsv>] [--out <file>] [--check]",
    );
    process.exit(2);
  }
  const phases = loadPhases(o);
  const { doc, problems, sources } = build({ base: o.base, phases, out: o.out });
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const outPath = resolve(ROOT, o.out);
  console.log(
    `path map: ${sources.r100 + sources.similar} git renames (${sources.r100} R100, ${sources.similar} renamed and edited), ${Object.keys(doc.files).length} file lines beyond the units, ${doc.units.length} unit lines from ${phases.map((p) => p.id).join(", ") || "no phase report"}, ${doc.added.length} added, ${doc.deleted.length} deleted`,
  );
  for (const p of problems.slice(0, 40)) console.log(`  problem: ${p}`);
  if (problems.length > 40) console.log(`  … ${problems.length - 40} more problems`);
  if (o.check) {
    // Compared as data: the file on disk went through the repository's formatter.
    const same =
      existsSync(outPath) &&
      JSON.stringify(JSON.parse(readFileSync(outPath, "utf8"))) === JSON.stringify(doc);
    console.log(
      same ? "path map: current" : "path map: differs from what the reports and git give",
    );
    process.exit(same && !problems.length ? 0 : 1);
  }
  writeFileSync(outPath, text);
  const formatter = resolve(ROOT, "node_modules/.bin/oxfmt");
  if (existsSync(formatter))
    execFileSync(formatter, ["-c", ".oxfmtrc.jsonc", o.out], { cwd: ROOT, stdio: "ignore" });
  process.exitCode = problems.length ? 1 : 0;
}
