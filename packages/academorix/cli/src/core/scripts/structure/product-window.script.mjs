#!/usr/bin/env node
// The move window as one command (product boundaries, 19 Nov 2026). Runs ONLY after the lead's words "open the window".
//
//   node packages/academorix/cli/bin/academorix.mjs structure product-window                  the plan: units in window order, the commands, nothing changes
//   node packages/academorix/cli/bin/academorix.mjs structure product-window --run            move each unit in turn: apply, lockfile, check, one commit per unit
//   node packages/academorix/cli/bin/academorix.mjs structure product-window --only a,b       some units only (unit paths)
//   node packages/academorix/cli/bin/academorix.mjs structure product-window --root <dir>     another worktree (a lane's, or a scratch copy)
//   node packages/academorix/cli/bin/academorix.mjs structure product-window --no-lockfile    skip the lockfile regeneration (by hand)
//   node packages/academorix/cli/bin/academorix.mjs structure product-window --no-commit      leave the changes staged, uncommitted
//   node packages/academorix/cli/bin/academorix.mjs structure product-window --scratch        scratch copy only: no git hooks on the commits, dirty tree allowed
//
// One unit at a time, stop at the first failure: a conflict, an import left unresolved, a failed commit. It is re-runnable:
// a unit already moved is `done` and skipped, so after a stop (or a fix) run the same command again.
// The moves themselves are packages/academorix/cli/src/core/scripts/structure/product-move.script.mjs; this script adds the order, the lockfile and the commits.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LOCKFILE_ARGS,
  commitMessage,
  findPnpm,
  orderUnits,
} from "#core/structure/functions/product-window.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const self = resolve(here, "../../../../../../..");
const MOVE = resolve(here, "./product-move.script.mjs");

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const arg = (n) => (flag(n) ? argv[argv.indexOf(n) + 1] : null);
const root = resolve(arg("--root") ?? self);
const only = (arg("--only") ?? "").split(",").filter(Boolean);
const scratch = flag("--scratch") && root !== self;

function plan() {
  const out = execFileSync("node", [MOVE, "--json", "--root", root], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return JSON.parse(out);
}

const placement = JSON.parse(
  readFileSync(
    resolve(root, "packages/academorix/cli/src/config/structure/product-units.json"),
    "utf8",
  ),
);
const todo = () =>
  orderUnits(plan().moves, placement.windowOrder ?? []).filter(
    (m) => !only.length || only.includes(m.unit),
  );

if (!flag("--run")) {
  const units = todo();
  const pnpm = findPnpm({ miseWhich: miseWhich });
  console.log(`window plan for ${root}: ${units.length} unit(s) to move, in this order`);
  units.forEach((m, i) =>
    console.log(
      `${i + 1}. ${m.unit} -> ${m.to}  files ${m.files}, state ${m.state}, conflicts ${m.conflicts.length}`,
    ),
  );
  console.log(
    `per unit: node packages/academorix/cli/bin/academorix.mjs structure product-move --apply --only <unit>; ${pnpm ? `${pnpm} ${LOCKFILE_ARGS.join(" ")}` : "lockfile by hand (no pnpm found)"}; check the unit is done with 0 unresolved imports; git add the moved and rewritten files; one commit`,
  );
  process.exit(units.some((m) => m.conflicts.length) ? 3 : 0);
}

function miseWhich() {
  const r = spawnSync("mise", ["which", "pnpm"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" });
}

const pnpm = flag("--no-lockfile") ? null : findPnpm({ miseWhich });
let moved = 0;
for (const m of todo()) {
  console.log(`\n== ${m.unit} -> ${m.to}`);
  // One tool: the move is the shared tool's (packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs of the tree being moved) with a one-unit plan
  // generated from the placement table; this script adds the order, the lockfile, the checks and the commit.
  const tool = resolve(
    root,
    "packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs",
  );
  if (!existsSync(tool)) {
    console.error(
      `STOP: ${root} has no packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs (the shared move tool).`,
    );
    process.exit(8);
  }
  const planFile = join(tmpdir(), `product-window-${m.unit.replaceAll("/", "_")}.json`);
  const emit = spawnSync(
    "node",
    [MOVE, "--emit-plan", "all", "--only", m.unit, "--out", planFile, "--root", root],
    { encoding: "utf8", maxBuffer: 1 << 28 },
  );
  if (emit.status !== 0) {
    console.error(`STOP: could not write the plan for ${m.unit}.\n${emit.stderr || emit.stdout}`);
    process.exit(emit.status || 1);
  }
  const dirty = git("status", "--porcelain").trim();
  if (dirty && !scratch) {
    console.error("STOP: the tree is not clean (commit first, Rule 0).");
    process.exit(2);
  }
  const r = spawnSync("node", [tool, planFile], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) {
    console.error(`STOP: the move tool exited ${r.status} on ${m.unit}.\n${r.stderr || r.stdout}`);
    process.exit(r.status || 1);
  }
  console.log(r.stdout.trim().split("\n")[0]);
  if (pnpm) {
    const l = spawnSync(pnpm, LOCKFILE_ARGS, { cwd: root, encoding: "utf8" });
    if (l.status !== 0) {
      console.error(`STOP: lockfile regeneration failed on ${m.unit}.\n${l.stderr || l.stdout}`);
      process.exit(4);
    }
  } else if (m.to.startsWith("packages/")) {
    console.log("lockfile: by hand (pnpm install --lockfile-only --offline --ignore-scripts)");
  }
  const after = plan();
  const now = after.moves.find((x) => x.unit === m.unit);
  if (now && now.state !== "done") {
    console.error(`STOP: ${m.unit} is ${now.state} after the apply, not done.`);
    process.exit(5);
  }
  if (after.totals.unresolvedAfter) {
    console.error(`STOP: ${after.totals.unresolvedAfter} import(s) unresolved after ${m.unit}.`);
    process.exit(6);
  }
  git("add", "-A", "--", ".");
  if (flag("--no-commit")) {
    moved++;
    continue;
  }
  const c = spawnSync(
    "git",
    [...(scratch ? ["-c", "core.hooksPath=/dev/null"] : []), "commit", "-q", "-F", "-"],
    { cwd: root, input: commitMessage(m), encoding: "utf8" },
  );
  if (c.status !== 0) {
    console.error(`STOP: the commit for ${m.unit} failed.\n${c.stderr || c.stdout}`);
    process.exit(7);
  }
  console.log(`committed: ${git("rev-parse", "--short", "HEAD").trim()}`);
  moved++;
}
console.log(`\n${moved} unit(s) moved.`);
