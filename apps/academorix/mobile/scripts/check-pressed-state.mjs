#!/usr/bin/env node
/**
 * Fail when a bare `Pressable` without a pressed state appears or a file gets more of them than
 * `pressed-state-baseline.json` allows (scripts/pressed-state.mjs). `--write-baseline` rewrites the
 * baseline from the tree (only to lower it: review the diff).
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { countBarePressables, pressableRegressions } from "./pressed-state.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..");
const BASELINE = join(here, "pressed-state-baseline.json");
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

const counts = countBarePressables(files);
if (process.argv.includes("--write-baseline")) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`pressed-state: baseline written (${Object.keys(sorted).length} files)`);
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
const bad = pressableRegressions(counts, baseline);
if (bad.length) {
  console.error(
    `check-pressed-state: bare Pressable without a pressed state (apps/academorix/docs/src/internal/standards/ui.md 5e). Use PressableScale, add active:opacity-70, or a \`// pressed-ok: <why>\` comment:\n  ${bad.join("\n  ")}`,
  );
  process.exit(1);
}
const left = Object.values(counts).reduce((a, b) => a + b, 0);
console.log(
  `pressed state ok (${Object.keys(files).length} files, ${left} older bare Pressables baselined)`,
);
