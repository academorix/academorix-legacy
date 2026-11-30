#!/usr/bin/env node
/** Fail when a directional icon does not mirror in RTL (scripts/rtl-icons.mjs). */
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { findUnmirroredIcons } from "./rtl-icons.mjs";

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

const offenders = findUnmirroredIcons(files);
if (offenders.length) {
  console.error(
    `check-rtl-icons: ${offenders.length} directional icon(s) without \`mirror\` (apps/academorix/docs/src/internal/standards/ui.md §5, LTR + RTL):\n  ${offenders.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(`rtl icons ok (${Object.keys(files).length} files)`);
