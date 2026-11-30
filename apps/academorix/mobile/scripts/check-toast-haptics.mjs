#!/usr/bin/env node
/** Fail when a success or danger toast fires without a haptic (scripts/toast-haptics.mjs). */
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative, sep } from "path";
import { fileURLToPath } from "url";

import { findSilentToasts } from "./toast-haptics.mjs";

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

const offenders = findSilentToasts(files);
if (offenders.length) {
  console.error(
    `check-toast-haptics: ${offenders.length} success / danger toast(s) without a haptic — use toastSuccess / toastFailure or call expo-haptics first (AGENTS.md rule 7):\n  ${offenders.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(`toast haptics ok (${Object.keys(files).length} files)`);
