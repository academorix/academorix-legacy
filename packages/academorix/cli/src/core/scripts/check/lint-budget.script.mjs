#!/usr/bin/env node
// Lint warning ratchet: a per-package budget of oxlint warnings that may only go down.
//
//   node packages/academorix/cli/bin/academorix.mjs check lint-budget                  check: a package over its budget fails
//   node packages/academorix/cli/bin/academorix.mjs check lint-budget --write          lower budgets to today's counts (never raises one); creates the file
//   node packages/academorix/cli/bin/academorix.mjs check lint-budget --diagnostics f  read oxlint's `--format json` output from a file (tests, dry runs)
//   pnpm academorix check lint-budget                                 (verify and CI's repository checks run it)
//
// One oxlint run over the repository, with the root config every package's `lint` script uses, grouped by workspace
// package (pnpm-workspace.yaml). The committed packages/academorix/cli/src/config/check/lint-budget.json holds today's count per package:
//   - a package over its budget fails (a new warning, or a new package with any warning: a new package starts at 0);
//   - a package under its budget passes and says so: lower the budget with --write in the same pull request;
//   - a budget of 0 means every warning in that package is an error (the package is clean and stays clean).
// Files outside every workspace package (.agents, tools/) are not counted: no package lints them. Never silence a rule to
// lower a count: a justified exception names its reason on the line (docs: handover/reports/lint-warnings-2026-11-17.md).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const BUDGET_FILE = join(root, "packages/academorix/cli/src/config/check/lint-budget.json");

/** Workspace package directories (relative to root) from pnpm-workspace.yaml's `packages:` globs. */
export function workspaceDirs(dir = root) {
  const yaml = readFileSync(join(dir, "pnpm-workspace.yaml"), "utf8");
  const block = /^packages:\n((?: {2}- .*\n)+)/m.exec(yaml)?.[1] ?? "";
  const out = [];
  for (const line of block.split("\n")) {
    const g = line
      .replace(/^ {2}- /, "")
      .replace(/["']/g, "")
      .trim();
    if (!g) continue;
    const dirs = g.endsWith("/*")
      ? existsSync(join(dir, g.slice(0, -2)))
        ? readdirSync(join(dir, g.slice(0, -2)))
            .map((n) => `${g.slice(0, -2)}/${n}`)
            .filter((p) => statSync(join(dir, p)).isDirectory())
        : []
      : [g];
    for (const p of dirs) if (existsSync(join(dir, p, "package.json"))) out.push(p);
  }
  return [...new Set(out)].sort();
}

/** Warnings per workspace package; files outside every package are left out. Every package is present (0 included). */
export function countByPackage(diagnostics, dirs) {
  const longest = [...dirs].sort((a, b) => b.length - a.length);
  const counts = Object.fromEntries(dirs.map((d) => [d, 0]));
  for (const d of diagnostics) {
    if (d.severity !== "warning") continue;
    const pkg = longest.find((p) => d.filename === p || d.filename.startsWith(`${p}/`));
    if (pkg) counts[pkg]++;
  }
  return counts;
}

/** Compare counts with the budget: { problems (fail), notes (can go down) }. */
export function compare(counts, budget) {
  const problems = [];
  const notes = [];
  for (const [pkg, n] of Object.entries(counts)) {
    const allowed = budget[pkg] ?? 0; // a package without a budget starts at 0
    if (n > allowed)
      problems.push(
        `${pkg}: ${n} warning(s), budget ${allowed}${allowed === 0 ? " (clean package: every warning is an error)" : ""}`,
      );
    else if (n < allowed)
      notes.push(`${pkg}: ${n} warning(s), budget ${allowed}: lower it with --write`);
  }
  for (const pkg of Object.keys(budget))
    if (!(pkg in counts))
      notes.push(`${pkg}: in the budget file but not a workspace package any more: remove it`);
  return { problems, notes };
}

/** The budget after --write: lowered to the count where it is lower, never raised; new packages get their count. */
export function lowered(counts, budget) {
  const next = {};
  for (const [pkg, n] of Object.entries(counts))
    next[pkg] = pkg in budget ? Math.min(budget[pkg], n) : n;
  return next;
}

function runOxlint() {
  const bin = process.env.OXLINT ?? join(root, "node_modules/.bin/oxlint");
  const r = spawnSync(bin, ["-c", ".oxlintrc.jsonc", "--format", "json", "."], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error || !r.stdout.trim().startsWith("{"))
    throw new Error(`oxlint did not answer: ${r.error?.message ?? r.stderr.slice(0, 200)}`);
  return JSON.parse(r.stdout).diagnostics;
}

function main(argv) {
  const args = argv.slice(2);
  const di = args.indexOf("--diagnostics");
  const diagnostics =
    di >= 0 ? JSON.parse(readFileSync(args[di + 1], "utf8")).diagnostics : runOxlint();
  const counts = countByPackage(diagnostics, workspaceDirs());
  const budget = existsSync(BUDGET_FILE) ? JSON.parse(readFileSync(BUDGET_FILE, "utf8")) : {};
  if (args.includes("--write")) {
    const next = lowered(counts, budget);
    writeFileSync(BUDGET_FILE, `${JSON.stringify(next, null, 2)}\n`);
    const raised = Object.keys(counts).filter((p) => p in budget && counts[p] > budget[p]);
    for (const p of raised)
      console.error(
        `lint-budget: ${p} is over its budget (${counts[p]} > ${budget[p]}): fix the warnings, the budget is never raised`,
      );
    console.log(
      `lint-budget: wrote ${Object.keys(next).length} package budgets, ${Object.values(next).reduce((a, b) => a + b, 0)} warnings`,
    );
    return raised.length ? 1 : 0;
  }
  const { problems, notes } = compare(counts, budget);
  for (const n of notes) console.log(`note ${n}`);
  for (const p of problems) console.error(`lint-budget: ${p}`);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const clean = Object.entries(budget).filter(([p, b]) => b === 0 && p in counts).length;
  console.log(
    `lint-budget: ${total} warning(s) in ${Object.keys(counts).length} packages (${clean} at 0, where a warning fails); ${problems.length} over budget`,
  );
  if (problems.length) {
    console.error(
      "A package's warning count may only go down: fix the new warnings (never silence the rule).",
    );
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv));
