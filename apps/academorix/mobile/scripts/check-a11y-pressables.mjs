#!/usr/bin/env node
/** Fail when a pressable has no accessibility role or label (scripts/a11y-pressables.mjs). */
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { findUnlabelledPressables } from "./a11y-pressables.mjs";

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

const offenders = findUnlabelledPressables(files);
if (offenders.length) {
  console.error(
    `check-a11y-pressables: ${offenders.length} pressable(s) without accessibilityRole / accessibilityLabel (AGENTS.md rule 6):\n  ${offenders.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(`a11y pressables ok (${Object.keys(files).length} files)`);
