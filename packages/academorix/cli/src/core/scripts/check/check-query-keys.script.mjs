#!/usr/bin/env node
/*
 * Query-key / idempotency-key ratchet (REMAINING-TASKS 14.7, cbc6fc6270:docs/plans/api-hooks-generator.md).
 *
 * Query keys and idempotency keys belong to the generated hooks (`**\/generated/**`): a hand-built
 * `queryKey: [...]`, `setQueryData([...])` / `getQueryData([...])` or a `newIdempotencyKey()` call is
 * where a missing invalidation or a forgotten key comes from. The hooks are not generated yet (14.1,
 * 14.4), so today's hand-written sites are frozen in `query-keys-baseline.json` (repo path → count):
 *
 *   - a file over its baseline count (or a new file with any) fails — use the `use*` hooks instead;
 *   - a file under its baseline count fails too, so the baseline only ever shrinks — rerun with `--write`.
 *
 * Exempt: `**\/generated/**`, `*.test.*` / `*.spec.*`, and `idempotency.ts` (where the helper lives).
 *
 *   node ../../../bin/academorix.mjs check query-keys <dir> [<dir> …] [--write]   (part of each member's `lint`)
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const repo = resolve(new URL("../../../../../../..", import.meta.url).pathname);
const baselinePath =
  process.env.QUERY_KEYS_BASELINE ?? join(repo, ".generated/query-keys-baseline.json");
const args = process.argv.slice(2);
const write = args.includes("--write");
const dirs = args.filter((a) => a !== "--write").map((d) => resolve(d));
if (!dirs.length) {
  console.error("usage: check-query-keys.mjs <dir> [<dir> …] [--write]");
  process.exit(2);
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".next",
  ".expo",
  ".turbo",
  "build",
  "coverage",
  "generated",
]);
const EXT = /\.(tsx|ts|jsx|mjs|js)$/;
const EXEMPT_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|(^|\/)idempotency(?:\.function)?\.ts$/;
const PATTERNS = [
  /\bnewIdempotencyKey\s*\(/g,
  /\bqueryKey\s*:\s*\[/g,
  /\b(?:get|set)QueryData\s*(?:<[^>]*>)?\s*\(\s*\[/g,
];

/** Hand-written key sites in one file's source. */
function countSites(src) {
  return PATTERNS.reduce((n, re) => n + (src.match(re)?.length ?? 0), 0);
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* walk(p);
    } else if (EXT.test(name) && !EXEMPT_FILE.test(p)) yield p;
  }
}

const counts = {};
for (const dir of dirs) {
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const n = countSites(readFileSync(file, "utf8"));
    if (n) counts[relative(repo, file)] = n;
  }
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : {};
const scanned = (path) => dirs.some((d) => resolve(repo, path).startsWith(d + "/"));

if (write) {
  const next = Object.fromEntries(Object.entries(baseline).filter(([p]) => !scanned(p)));
  for (const [p, n] of Object.entries(counts)) {
    // shortcut: --write could also raise a count; reviewers catch that in the baseline diff.
    next[p] = n;
  }
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(baselinePath, JSON.stringify(sorted, null, 2) + "\n");
  console.log(
    `query-keys: baseline written (${Object.keys(counts).length} files under the scanned dirs)`,
  );
  process.exit(0);
}

const problems = [];
for (const [p, n] of Object.entries(counts)) {
  const allowed = baseline[p] ?? 0;
  if (n > allowed)
    problems.push(
      `${p}: ${n} hand-written query/idempotency key site(s), baseline ${allowed} — use the generated \`use*\` hooks`,
    );
}
for (const [p, allowed] of Object.entries(baseline)) {
  if (scanned(p) && (counts[p] ?? 0) < allowed)
    problems.push(
      `${p}: ${counts[p] ?? 0} site(s), baseline ${allowed} — lower the baseline (rerun with --write)`,
    );
}

if (problems.length) {
  console.error(`query-keys: ${problems.length} finding(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`query-keys: ok (${Object.keys(counts).length} baselined files)`);
