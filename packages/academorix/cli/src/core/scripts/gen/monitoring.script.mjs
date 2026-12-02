#!/usr/bin/env node
// `runway gen monitoring [--check]`: the monitoring plan, generated from every unit's runway.yaml `monitoring:`
// block (ADR 0084 section 12, ACA-3026).
//
//   pnpm academorix gen monitoring            write .generated/monitoring/ and print the Better Stack plan count
//   pnpm academorix gen monitoring --check    fail when the committed .generated/monitoring/ is stale (a hand edit,
//                                             or a runway.yaml changed without regenerating), or a declaration is wrong
//
// Rules O1 to O3 (an unwatched endpoint or cron, a declaration that is wrong) fail here as in
// `academorix check runway`; O4 (over the Better Stack free plan) is printed, never a failure.
// Gen reads the repository only: no network, no credential, no secret value.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadUnits } from "../../runway/functions/runway-lib.function.mjs";
import { staleFiles } from "../../runway/src/functions/edge.function.mjs";
import {
  budgetLines,
  buildMonitoring,
  GENERATED_DIR,
  monitoringFiles,
} from "../../runway/src/functions/monitoring.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRoot = resolve(here, "../../../../../../..");

/**
 * Generate (or check) for the tree at `root`. Returns { ok, lines, files } and touches the disk only when
 * `write` is true and there is no error.
 */
export function runGenMonitoring({ root = defaultRoot, check = false, write = !check } = {}) {
  const units = loadUnits(root);
  const built = buildMonitoring(units, { root });
  const files = monitoringFiles(built);
  const lines = [];
  const errors = built.findings.filter((f) => f.level !== "warn");
  for (const f of errors) lines.push(`${f.id} ${f.file}: ${f.message}`);
  if (errors.length) {
    lines.push(`gen monitoring: ${errors.length} finding(s); nothing written`);
    return { ok: false, lines, files };
  }
  lines.push(...budgetLines(built.budget));
  if (check) {
    const stale = staleFiles(root, files, GENERATED_DIR);
    for (const s of stale) lines.push(`stale: ${s}`);
    if (stale.length) {
      lines.push(
        `gen monitoring: ${GENERATED_DIR} is stale: run \`pnpm academorix gen monitoring\` and commit it`,
      );
      return { ok: false, lines, files };
    }
    lines.push(`gen monitoring: ${GENERATED_DIR} is up to date`);
    return { ok: true, lines, files };
  }
  if (write) {
    const dir = join(root, GENERATED_DIR);
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir)) if (!(name in files)) rmSync(join(dir, name));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    lines.push(`gen monitoring: wrote ${Object.keys(files).length} files to ${GENERATED_DIR}`);
  }
  return { ok: true, lines, files };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootArg = process.argv.indexOf("--root");
  const { ok, lines } = runGenMonitoring({
    root: rootArg > -1 ? resolve(process.argv[rootArg + 1]) : defaultRoot,
    check: process.argv.includes("--check"),
  });
  for (const l of lines) (ok ? console.log : console.error)(l);
  process.exit(ok ? 0 : 1);
}
