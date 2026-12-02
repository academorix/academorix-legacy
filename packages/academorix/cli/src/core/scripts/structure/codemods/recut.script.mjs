#!/usr/bin/env node
// Academorix file contract:
// Purpose: re-cut a branch made before window B (ACA-694) onto the window's layout: every path the branch added at an old
//   place is `git mv`-ed to its new place (the window path map, move-plans/window-b-pathmap.json), and the rules' string
//   rewrites run over every file the branch added or changed. A path the map cannot place (it lands in a folder the window
//   split or emptied) is listed as unresolved. Files the branch only changed follow their rename when it is rebased.
// Boundary: dry run by default: reads the branch through git and writes nothing. `--apply` writes only in a clean checkout
//   of that branch, never in the hub (a bare repository or a checkout under /work/git) and never commits.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md section 9 (moves are scripts), ADR 0072
//
//   node packages/academorix/cli/bin/academorix.mjs structure recut --branch <ref> [--map <window-b-pathmap.json>] [--apply] [--json]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unitMap } from "./pathmap.script.mjs";
import { isFrozenRecordPath } from "../../../structure/functions/migration-record.function.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../../../../../..");
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 30 });
const TEXT =
  /\.(ts|tsx|mts|cts|js|mjs|cjs|json|jsonc|ya?ml|md|mdx|txt|sh|toml|html|css|sql)$|(^|\/)[^./]+$/;

/** The new place of an old path: its file line, else the longest unit that holds it, else unchanged. */
export function placeOf(map, p) {
  return map.files[p] ?? unitMap(map.units, p);
}

/**
 * The folders the window emptied without a unit line that carries them (a split folder: its files went to several
 * places by file lines). A new file there has no single place to go.
 */
export function emptiedFolders(map, baseFiles, finalFiles) {
  const finalDirs = new Set();
  for (const f of finalFiles)
    for (let d = posix.dirname(f); d !== "."; d = posix.dirname(d)) finalDirs.add(d);
  const out = new Set();
  for (const f of baseFiles) {
    const d = posix.dirname(f);
    if (d === "." || finalDirs.has(d)) continue;
    if (unitMap(map.units, d) !== d) continue; // a unit carries the folder
    out.add(d);
  }
  return out;
}

/** The plan for one branch: moves, rewrites, unresolved paths, notes. Pure apart from git reads. */
export async function planBranch(map, branch, rules) {
  const mb = git("merge-base", map.base, branch).trim();
  const ns = git("diff", "-M100%", "-l100000", "--name-status", mb, branch)
    .split("\n")
    .filter(Boolean);
  const baseFiles = git("ls-tree", "-r", "--name-only", map.base).split("\n").filter(Boolean);
  const baseSet = new Set(baseFiles);
  const deletedSet = new Set(map.deleted);
  const finalFiles = baseFiles
    .filter((f) => !deletedSet.has(f))
    .map((f) => placeOf(map, f))
    .concat(map.added);
  const emptied = emptiedFolders(map, baseFiles, finalFiles);
  const finalSet = new Set(finalFiles);
  const moves = [];
  const unresolved = [];
  const follows = [];
  const touched = [];
  for (const line of ns) {
    const [st, a, b] = line.split("\t");
    const path = st.startsWith("R") ? b : a;
    if (st === "D") continue;
    if (st === "A" || st.startsWith("R")) {
      const to = placeOf(map, path);
      if (to !== path) moves.push({ from: path, to });
      else if (emptied.has(posix.dirname(path)))
        unresolved.push(
          `${path}: its folder was split or emptied by the window and no unit line places it`,
        );
      else if (finalSet.has(path) && !baseSet.has(path))
        unresolved.push(`${path}: the window already puts another file at this path`);
      touched.push({ old: path, now: to, at: to });
    } else {
      const to = placeOf(map, path);
      if (deletedSet.has(path))
        unresolved.push(`${path}: changed by the branch, deleted by the window`);
      else if (to !== path) follows.push({ from: path, to });
      // A changed file is rewritten where the branch has it; the rebase carries the change through the rename.
      touched.push({ old: path, now: to, at: path });
    }
  }
  const rewrites = [];
  for (const t of touched) {
    // an applied migration or a legal record is never rewritten (its bytes are the record)
    if (!TEXT.test(t.old) || isFrozenRecordPath(t.old) || isFrozenRecordPath(t.now)) continue;
    let text;
    try {
      text = git("show", `${branch}:${t.old}`);
    } catch {
      continue;
    }
    if (text.includes("\0")) continue;
    let next = text;
    for (const r of rules)
      next = r.mod.recutText ? r.mod.recutText(next, { file: t.now, map }) : next;
    if (next !== text) {
      const was = text.split("\n");
      const lines = next
        .split("\n")
        .map((now, i) => ({ line: i + 1, was: was[i] ?? "", now }))
        .filter((x) => x.was !== x.now);
      rewrites.push({ file: t.now, at: t.at, from: t.old, text: next, lines });
    }
  }
  return { branch, mergeBase: mb, moves, follows, unresolved, rewrites };
}

function refuseHub() {
  const bare = git("rev-parse", "--is-bare-repository").trim() === "true";
  const top = bare ? ROOT : git("rev-parse", "--show-toplevel").trim();
  const common = resolve(ROOT, git("rev-parse", "--git-common-dir").trim());
  if (bare || top.startsWith("/work/git/"))
    throw new Error(`refusing to write in the hub (${top}); run --apply in a scratch clone`);
  return { top, common };
}

function args(argv) {
  const o = {
    map: "packages/academorix/cli/src/config/structure/codemods/move-plans/window-b-pathmap.json",
    branches: [],
    apply: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--map") o.map = argv[++i];
    else if (argv[i] === "--branch") o.branches.push(argv[++i]);
    else if (argv[i] === "--apply") o.apply = true;
    else if (argv[i] === "--json") o.json = true;
  }
  return o;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = args(process.argv.slice(2));
  if (!o.branches.length) {
    console.error(
      "usage: recut.mjs --branch <ref> [--branch <ref> ...] [--map <pathmap.json>] [--apply] [--json]",
    );
    process.exit(2);
  }
  if (o.apply && o.branches.length !== 1) {
    console.error("--apply takes one branch, checked out in a scratch clone");
    process.exit(2);
  }
  const map = JSON.parse(readFileSync(resolve(ROOT, o.map), "utf8"));
  const rules = [];
  for (const name of map.rules ?? [])
    rules.push({
      name,
      mod: await import(
        new URL(`../../../structure/codemods/rules/functions/${name}.function.mjs`, import.meta.url)
          .href
      ),
    });
  for (const r of rules)
    if (!r.mod.recutText)
      console.log(`  note: rule ${r.name} has no recutText; its string rewrites are not replayed`);
  let unresolvedTotal = 0;
  const reports = [];
  for (const branch of o.branches) {
    const p = await planBranch(map, branch, rules);
    unresolvedTotal += p.unresolved.length;
    reports.push(p);
    if (o.json) continue;
    console.log(
      `recut ${branch} (merge base ${p.mergeBase.slice(0, 10)}, map base ${map.base.slice(0, 10)})`,
    );
    console.log(
      `  ${p.moves.length} path(s) to move, ${p.follows.length} changed file(s) that follow a rename, ${p.rewrites.length} file(s) to rewrite, ${p.unresolved.length} unresolved`,
    );
    for (const m of p.moves) console.log(`    git mv ${m.from} ${m.to}`);
    for (const f of p.follows) console.log(`    follows: ${f.from} -> ${f.to}`);
    for (const r of p.rewrites)
      for (const l of r.lines)
        console.log(
          `    ${r.file}:${l.line}  ${l.was.trim().slice(0, 140)}  ->  ${l.now.trim().slice(0, 140)}`,
        );
    for (const u of p.unresolved) console.log(`    unresolved: ${u}`);
  }
  if (o.json)
    console.log(
      JSON.stringify(
        reports.map(({ rewrites, ...r }) => ({
          ...r,
          rewrites: rewrites.map((w) => ({ file: w.file, lines: w.lines.length })),
        })),
        null,
        2,
      ),
    );
  if (o.apply) {
    refuseHub();
    const p = reports[0];
    const head = git("rev-parse", "HEAD").trim();
    if (head !== git("rev-parse", p.branch).trim()) throw new Error(`check out ${p.branch} first`);
    if (git("status", "--porcelain").trim()) throw new Error("the checkout is not clean");
    if (p.unresolved.length) throw new Error("unresolved paths: place them in the map first");
    for (const m of p.moves) {
      mkdirSync(resolve(ROOT, posix.dirname(m.to)), { recursive: true });
      git("mv", m.from, m.to);
    }
    for (const r of p.rewrites) writeFileSync(resolve(ROOT, r.at), r.text);
    console.log(`recut: moved ${p.moves.length}, rewrote ${p.rewrites.length}; nothing committed`);
  } else if (!o.json) console.log("recut: dry run, nothing written");
  process.exitCode = unresolvedTotal ? 1 : 0;
}
