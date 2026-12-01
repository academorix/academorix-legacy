#!/usr/bin/env node
// Merge-time migration-order gate (ACA-2851). A branch may only ADD migrations numbered above its base's highest for
// that database. Encore skips any migration numbered at or below the version a database has recorded, so a file added
// "below" development (two branches taking the same next number, a branch cut before another landed) is skipped
// wherever the higher one deployed first, silently. Trains renumber on rebase; this gate says which file and the next
// free number.
//
//   node packages/academorix/cli/src/core/scripts/check/check-migration-order.mjs [--base <rev>] [--head <rev>] [--json]
//
//   --base  the base to compare with: a train base, or the branch the change merges into. Default: $MIGRATION_ORDER_BASE,
//           else origin/development, else development. CI passes HEAD^1 (a pull request's merge commit: its first
//           parent is the base tip). The check compares with BOTH the merge-base of HEAD and the base, and the base tip.
//   --head  a commit to check instead of the working tree (default: the working tree's migration folders).
//
// A base or merge-base it cannot resolve fails the check (exit 1): it never passes for want of a base.
// Exit: 0 fine, 1 a problem (or no base), 2 a wrong command line. Runs in `pnpm migrations:check` (verify, CI, box-green).
import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { migrationFolders } from "./check-migration-numbers.script.mjs";
import {
  inventory,
  makeGit,
  mergeOrderProblems,
  resolveCommit,
  revInventory,
} from "./migration-order-lib.mjs";

const DEFAULT_BASES = ["origin/development", "refs/heads/development"];

/** The working tree's migration files under `root`, as repository paths. */
export function worktreeFiles(root) {
  const services = join(root, "services");
  if (!existsSync(services)) return [];
  const files = [];
  for (const folder of migrationFolders(services))
    for (const f of readdirSync(folder))
      if (f.endsWith(".sql")) files.push(relative(root, join(folder, f)).split("\\").join("/"));
  return files;
}

/**
 * Run the gate. Returns `{ code, lines }`; never throws for a git problem (that is a failure, code 1).
 * @param {object} p
 * @param {string} [p.base] explicit base
 * @param {string} [p.head] commit to check (default: working tree)
 * @param {string} p.root repository root
 * @param {Record<string, string | undefined>} [p.env]
 * @param {(args: string[], o?: { allowFail?: boolean }) => { status: number, stdout: string }} [p.git]
 */
export function checkOrder({ base, head, root, env = process.env, git = makeGit({ cwd: root }) }) {
  const lines = [];
  const candidates = base
    ? [base]
    : env.MIGRATION_ORDER_BASE
      ? [env.MIGRATION_ORDER_BASE]
      : DEFAULT_BASES;
  let baseTip = null;
  let baseName = "";
  for (const c of candidates) {
    baseTip = resolveCommit(git, c);
    if (baseTip) {
      baseName = c;
      break;
    }
  }
  if (!baseTip) {
    lines.push(
      `check-migration-order: cannot resolve a base (tried ${candidates.join(", ")}): pass --base <rev> or set MIGRATION_ORDER_BASE (the check never passes without one)`,
    );
    return { code: 1, lines };
  }
  const headCommit = resolveCommit(git, head ?? "HEAD");
  if (!headCommit) {
    lines.push(`check-migration-order: cannot resolve ${head ?? "HEAD"}`);
    return { code: 1, lines };
  }
  const mb = git(["merge-base", headCommit, baseTip], { allowFail: true });
  const mergeBase = mb.status === 0 ? mb.stdout.trim() : "";
  if (!/^[0-9a-f]{40}$/.test(mergeBase)) {
    lines.push(
      `check-migration-order: no merge-base between ${head ?? "HEAD"} and ${baseName} (a shallow clone? fetch more history, or pass --base)`,
    );
    return { code: 1, lines };
  }
  let headInv;
  let baseInv;
  let mergeBaseInv;
  try {
    headInv = head ? revInventory(git, headCommit) : inventory(worktreeFiles(root));
    baseInv = revInventory(git, baseTip);
    mergeBaseInv = mergeBase === baseTip ? baseInv : revInventory(git, mergeBase);
  } catch (e) {
    lines.push(`check-migration-order: ${e instanceof Error ? e.message : String(e)}`);
    return { code: 1, lines };
  }
  const problems = mergeOrderProblems({ head: headInv, mergeBase: mergeBaseInv, baseTip: baseInv });
  for (const p of problems)
    lines.push(
      `check-migration-order: ${p.service}: ${p.file} (number ${p.number}) is at or below ${baseName}'s highest (${p.highest}) for this database; Encore would skip it where ${p.highest} already ran. Renumber it to ${p.nextFree} or above.`,
    );
  if (problems.length) {
    lines.push(
      `check-migration-order: ${problems.length} migration(s) below the base (${baseName} ${baseTip.slice(0, 10)}, merge-base ${mergeBase.slice(0, 10)}). A branch may only add migrations above its base's highest; renumber on rebase.`,
    );
    return { code: 1, lines, problems };
  }
  lines.push(
    `check-migration-order: ok (${headInv.size} migration folders; every added migration is above ${baseName}'s highest, base ${baseTip.slice(0, 10)}, merge-base ${mergeBase.slice(0, 10)})`,
  );
  return { code: 0, lines, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        base: { type: "string" },
        head: { type: "string" },
        json: { type: "boolean", default: false },
      },
    }));
  } catch (e) {
    console.error(`check-migration-order: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
  const root = resolve(fileURLToPath(new URL("../../../../../../..", import.meta.url)));
  const r = checkOrder({ base: values.base, head: values.head, root });
  if (values.json)
    console.log(JSON.stringify({ code: r.code, problems: r.problems ?? [] }, null, 2));
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}
