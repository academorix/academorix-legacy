#!/usr/bin/env node
// All-migrations sweep (ACA-2851): over a base (development) and any branches or trains on their way, report both clash
// kinds before anything boards:
//   - duplicate:      two files with one number in one database folder (in the base itself, or between branches, or a
//                     branch against the base): Encore refuses to start the whole app;
//   - below-deployed: a migration the deployed revision does not hold, numbered at or below what the environment has
//                     (the deployed revision's highest for that database, or its applied version when given): Encore
//                     would skip it, silently.
// Read-only: git ls-tree / grep / merge-base / for-each-ref only. Reuses the model of the 22d board sweep
// (/work/tmp/agents/renumber-2584-sweep/sweep.py): a branch contributes the files it adds over its merge-base with the
// base, minus the ones the base already holds.
//
//   node packages/academorix/cli/src/core/scripts/check/migration-sweep.mjs [--base <rev>] [--deployed <rev>] [--applied <file.json>]
//        [--refs <for-each-ref pattern>]... [--json <out.json>] [<rev>...]
//
//   --base      default origin/development, else development
//   --deployed  the revision the environment runs (default origin/main, else main; staging rolls from main)
//   --applied   JSON {"<database>": <applied version>} read from the environment by hand (optional, read-only data)
//   --refs      add every ref matching a pattern, e.g. 'refs/heads/feat/*'
//
// Exit: 0 no clash, 1 a clash (listed), 2 a wrong command line or an unresolvable revision.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  belowDeployed,
  findDuplicates,
  inventory,
  makeGit,
  mapDatabases,
  resolveCommit,
  revDeclarations,
  revInventory,
  serviceOf,
  treeFiles,
} from "./migration-order-lib.mjs";

/**
 * Sweep. Pure apart from `git` (read-only).
 * @param {object} p
 * @param {Function} p.git
 * @param {string} p.base resolved base commit
 * @param {string | null} p.deployed resolved deployed commit (null: no below-deployed check)
 * @param {Array<{ label: string, sha: string }>} p.revs branches/trains
 * @param {Record<string, number>} [p.applied] database → applied version
 */
export function sweep({ git, base, deployed, revs, applied = {} }) {
  const baseFiles = treeFiles(git, base);
  const baseInv = inventory(baseFiles);
  const basePaths = new Set(baseFiles.map((f) => f.path));
  // Candidates: the base's own files, then every file a rev adds over its merge-base, minus what the base holds.
  const candidates = new Map();
  // one list per service (serviceOf), under the first folder seen for it, so a file Window B moved to its new folder is
  // one candidate, not two (one file name per service, as it was one path per folder)
  const folderOf = new Map();
  const add = (e, from) => {
    const key = serviceOf(e.dir);
    if (!folderOf.has(key)) folderOf.set(key, e.dir);
    const dir = folderOf.get(key);
    const list = candidates.get(dir) ?? [];
    if (!list.some((x) => x.file === e.file)) list.push({ ...e, from });
    candidates.set(dir, list);
  };
  for (const [, list] of baseInv) for (const e of list) add(e, "base");
  const skipped = [];
  for (const r of revs) {
    const mb = git(["merge-base", base, r.sha], { allowFail: true }).stdout.trim();
    if (!/^[0-9a-f]{40}$/.test(mb)) {
      skipped.push(`${r.label}: no merge-base with the base`);
      continue;
    }
    const mbPaths = new Set(treeFiles(git, mb).map((f) => f.path));
    for (const [, list] of revInventory(git, r.sha))
      for (const e of list) if (!mbPaths.has(e.path) && !basePaths.has(e.path)) add(e, r.label);
  }
  for (const list of candidates.values())
    list.sort((a, b) => a.number - b.number || a.file.localeCompare(b.file));

  const duplicates = findDuplicates(candidates).map((d) => ({
    ...d,
    from: d.files.map((f) => (candidates.get(d.dir) ?? []).find((e) => e.file === f)?.from ?? null),
  }));

  let below = [];
  if (deployed) {
    const deployedInv = revInventory(git, deployed);
    const appliedByDir = new Map();
    if (Object.keys(applied).length) {
      const { databases } = mapDatabases(deployedInv, revDeclarations(git, deployed));
      const { databases: baseDbs } = mapDatabases(baseInv, revDeclarations(git, base));
      for (const db of [...databases, ...baseDbs])
        if (Number.isInteger(applied[db.name])) appliedByDir.set(db.dir, applied[db.name]);
    }
    below = belowDeployed({ candidates, deployed: deployedInv, applied: appliedByDir });
  }
  return { duplicates, below, skipped, folders: candidates.size };
}

/** The human lines for a sweep result. */
export function report(result, { baseLabel, deployedLabel }) {
  const lines = [];
  for (const d of result.duplicates)
    lines.push(
      `duplicate: ${d.service} number ${d.number} (${d.direction}): ${d.files.map((f, i) => `${f} [${d.from[i] ?? "?"}]`).join(", ")}`,
    );
  for (const b of result.below)
    lines.push(
      `below deployed: ${b.service}: ${b.file} [${b.from ?? "?"}] (number ${b.number}) is at or below ${b.applied !== null ? `the applied version ${b.applied}` : `${deployedLabel}'s highest ${b.deployedHighest}`} and ${deployedLabel} does not hold it`,
    );
  for (const s of result.skipped) lines.push(`skipped: ${s}`);
  lines.push(
    `migration-sweep: ${result.folders} folders over ${baseLabel}${deployedLabel ? ` vs deployed ${deployedLabel}` : " (no deployed revision: duplicates only)"}: ${result.duplicates.length} duplicate(s), ${result.below.length} below deployed`,
  );
  return lines;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        base: { type: "string" },
        deployed: { type: "string" },
        applied: { type: "string" },
        refs: { type: "string", multiple: true },
        json: { type: "string" },
      },
    });
  } catch (e) {
    console.error(`migration-sweep: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
  const { values, positionals } = parsed;
  const git = makeGit();
  const first = (list) =>
    list.map((r) => [r, resolveCommit(git, r)]).find(([, s]) => s) ?? [list[0], null];
  const [baseLabel, base] = first(
    values.base ? [values.base] : ["origin/development", "refs/heads/development"],
  );
  if (!base) {
    console.error(`migration-sweep: cannot resolve the base ${baseLabel}`);
    process.exit(2);
  }
  const [deployedLabel, deployed] = first(
    values.deployed ? [values.deployed] : ["origin/main", "refs/heads/main"],
  );
  if (values.deployed && !deployed) {
    console.error(`migration-sweep: cannot resolve --deployed ${values.deployed}`);
    process.exit(2);
  }
  const revs = [];
  for (const p of positionals) {
    const sha = resolveCommit(git, p);
    if (!sha) {
      console.error(`migration-sweep: cannot resolve ${p}`);
      process.exit(2);
    }
    revs.push({ label: p, sha });
  }
  for (const pattern of values.refs ?? []) {
    const out = git(["for-each-ref", "--format=%(refname:short) %(objectname)", pattern]).stdout;
    for (const line of out.split("\n").filter(Boolean)) {
      const [label, sha] = line.split(" ");
      if (sha !== base) revs.push({ label, sha });
    }
  }
  let applied = {};
  if (values.applied) {
    try {
      applied = JSON.parse(readFileSync(values.applied, "utf8"));
    } catch (e) {
      console.error(`migration-sweep: --applied: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(2);
    }
  }
  const result = sweep({ git, base, deployed, revs, applied });
  const lines = report(result, { baseLabel, deployedLabel: deployed ? deployedLabel : "" });
  if (values.json)
    writeFileSync(
      values.json,
      `${JSON.stringify({ base, baseLabel, deployed, deployedLabel, revs, ...result }, null, 1)}\n`,
    );
  const clash = result.duplicates.length + result.below.length > 0;
  for (const l of lines) (clash ? console.error : console.log)(l);
  if (clash)
    console.error(
      `migration-sweep: clashes in ${[...new Set([...result.duplicates, ...result.below].map((c) => serviceOf(c.dir)))].join(", ")}`,
    );
  process.exit(clash ? 1 : 0);
}
