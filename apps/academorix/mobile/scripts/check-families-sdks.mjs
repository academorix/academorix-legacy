#!/usr/bin/env node
/** Fail when the mobile build breaks the Families-policy SDK rules in scripts/families-sdks.mjs. */
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

import { REQUIRED_OPTIONS, checkFamiliesSdks } from "./families-sdks.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
const sources = Object.fromEntries(
  Object.keys(REQUIRED_OPTIONS).map((f) => {
    const p = join(root, f);
    return [f, existsSync(p) ? readFileSync(p, "utf8") : undefined];
  }),
);

const errors = checkFamiliesSdks({ deps, sources });
if (errors.length) {
  console.error(
    `Families SDK check failed (src/content/store/play-console.md 5a):\n  - ${errors.join("\n  - ")}`,
  );
  process.exit(1);
}
console.log(`families sdks ok (${deps.length} deps, none denied)`);
