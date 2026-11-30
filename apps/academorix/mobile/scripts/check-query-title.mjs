#!/usr/bin/env node
/**
 * Fail when a `QueryState` / `QueryPending` without a `title` appears, or a file gets more of them
 * than `query-title-baseline.json` allows (scripts/query-title.mjs). `--write-baseline` rewrites the
 * baseline from the tree (only to lower it: review the diff).
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { countUntitled, titleRegressions } from "./query-title.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..");
const BASELINE = join(here, "query-title-baseline.json");
const files = {};
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".tsx"))
      files[relative(root, p).split(sep).join("/")] = readFileSync(p, "utf8");
  }
};
for (const d of ["src/app", "src/components"]) walk(join(root, d));

const counts = countUntitled(files);
if (process.argv.includes("--write-baseline")) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`query-title: baseline written (${Object.keys(sorted).length} files)`);
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
const bad = titleRegressions(counts, baseline);
if (bad.length) {
  console.error(
    `check-query-title: a failed load must name what did not load (apps/academorix/docs/src/internal/standards/ui.md section 5). Pass title={t("mobile.queryState.title.<key>")}:\n  ${bad.join("\n  ")}`,
  );
  process.exit(1);
}
const left = Object.values(counts).reduce((a, b) => a + b, 0);
console.log(
  `query titles ok (${Object.keys(files).length} files, ${left} older untitled states baselined)`,
);
