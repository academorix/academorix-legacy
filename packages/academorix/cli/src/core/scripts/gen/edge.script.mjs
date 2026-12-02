#!/usr/bin/env node
// `runway gen edge [--check]`: the edge's tables, routes and attach plan, generated from every unit's
// runway.yaml `edge:` block (ADR 0084 section 9.2, ACA-3024).
//
//   pnpm academorix gen edge            write .generated/edge/
//   pnpm academorix gen edge --check    fail when the committed .generated/edge/ is stale (a hand edit, or a
//                                       runway.yaml changed without regenerating), or when a declaration is wrong
//
// One host, one owner runs here and fails the build when two units claim the same host, family, route pattern or
// catch-all, or when a wildcard of one unit covers another unit's host without an `except` (rule E1 of
// `academorix check runway`). Gen never calls Cloudflare and needs no credential.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadUnits } from "../../runway/functions/runway-lib.function.mjs";
import { buildEdge, GENERATED_DIR, staleFiles } from "../../runway/src/functions/edge.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRoot = resolve(here, "../../../../../../..");

/**
 * Generate (or check) for the tree at `root`. Returns { ok, lines, files } and touches the disk only when
 * `write` is true and there is no finding.
 */
export function runGenEdge({ root = defaultRoot, check = false, write = !check } = {}) {
  const units = loadUnits(root);
  const { files, findings } = buildEdge(units);
  const lines = [];
  if (Object.keys(files).length === 0) {
    lines.push("gen edge: no unit declares an edge: block");
    return { ok: false, lines, files };
  }
  for (const f of findings) lines.push(`${f.id} ${f.file}: ${f.message}`);
  if (findings.length) {
    lines.push(`gen edge: ${findings.length} finding(s); nothing written`);
    return { ok: false, lines, files };
  }
  if (check) {
    const stale = staleFiles(root, files);
    for (const s of stale) lines.push(`stale: ${s}`);
    if (stale.length) {
      lines.push(
        `gen edge: ${GENERATED_DIR} is stale: run \`pnpm academorix gen edge\` and commit it`,
      );
      return { ok: false, lines, files };
    }
    lines.push(`gen edge: ${GENERATED_DIR} is up to date`);
    return { ok: true, lines, files };
  }
  if (write) {
    const dir = join(root, GENERATED_DIR);
    mkdirSync(dir, { recursive: true });
    for (const name of readdirSync(dir)) if (!(name in files)) rmSync(join(dir, name));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    lines.push(`gen edge: wrote ${Object.keys(files).length} files to ${GENERATED_DIR}`);
  }
  return { ok: true, lines, files };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootArg = process.argv.indexOf("--root");
  const { ok, lines } = runGenEdge({
    root: rootArg > -1 ? resolve(process.argv[rootArg + 1]) : defaultRoot,
    check: process.argv.includes("--check"),
  });
  for (const l of lines) (ok ? console.log : console.error)(l);
  process.exit(ok ? 0 : 1);
}
