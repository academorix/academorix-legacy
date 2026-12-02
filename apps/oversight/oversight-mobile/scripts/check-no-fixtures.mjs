#!/usr/bin/env node
/*
 * Only src/functions/api.function.ts may import an adapter of @academorix/oversight-api (the fixture, the HTTP client or
 * the mock server). Screens read the hooks of `@academorix/oversight-api/react` and never know which
 * adapter answers: the same rule as the web app's `scripts/check-no-fixtures.mjs`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ALLOWED = new Set(["src/functions/api.function.ts"]);
const ADAPTER =
  /["']@academorix\/oversight-api\/(fixture|http)(\/[^"']*)?["']|oversight-api\/src\/(fixture|http)\//;
const problems = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      const rel = relative(root, path);
      if (!ALLOWED.has(rel) && ADAPTER.test(readFileSync(path, "utf8"))) problems.push(rel);
    }
  }
}

for (const dir of ["src"]) walk(join(root, dir));
if (problems.length) {
  console.error("These files import an adapter (only src/functions/api.function.ts may):");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log("check-no-fixtures: only src/functions/api.function.ts builds the client.");
