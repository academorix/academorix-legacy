#!/usr/bin/env node
/** Fail when a mobile screen/component uses a hex colour instead of a theme token (scripts/hex-colours.mjs). */
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { findHexOffenders } from "./hex-colours.mjs";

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
for (const d of ["app", "components", "lib"]) walk(join(root, d));

const offenders = findHexOffenders(files);
if (offenders.length) {
  console.error(
    `check-hex: ${offenders.length} file(s) use a hex colour — use theme tokens (apps/docs/src/internal/standards/ui.md §4):\n  ${offenders.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(`hex ok (${Object.keys(files).length} files)`);
