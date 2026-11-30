#!/usr/bin/env node
/** Fail when a screen's pending branch is a bare skeleton (scripts/query-pending.mjs). */
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { findBareSkeletons } from "./query-pending.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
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

const offenders = findBareSkeletons(files);
if (offenders.length) {
  console.error(
    `check-query-pending: ${offenders.length} bare skeleton(s) that never show the offline / error state — use <QueryPending query={q} /> (row 4.24):\n  ${offenders.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(`query pending states ok (${Object.keys(files).length} files)`);
