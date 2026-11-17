// The Studio seed (apps/studio/scripts/*) imports the content layer by relative path and does not know the
// web app's `@/` alias. A file the seed reaches that imports through `@/` breaks the Studio typecheck and the
// seed itself. This guard lists those files and fails on an alias import.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

// What the seed reaches: the whole content layer and the plain-data files its documents import.
// `content/index.ts` is the runtime loader (it reads Sanity and the website service through `@/`); the seed
// imports `local`, `ar`, `ru`, `library`, `translate`, `dictionaries` and `schema` instead, never the loader.
const loader = join(root, "lib/marketing/content/index.ts");
const files = [
  ...walk(join(root, "lib/marketing/content")).filter((f) => f !== loader),
  join(root, "lib/marketing/plan-facts.ts"),
  join(root, "lib/marketing/residency.ts"),
  join(root, "components/land/sections/integrations/catalogue.ts"),
  join(root, "components/land/sections/integrations/marks.ts"),
  join(root, "lib/sanity/normalize.ts"),
];

test("the seed reaches a sensible number of files (the guard cannot pass on an empty list)", () => {
  assert.ok(files.length > 50, `only ${files.length} files`);
});

test("no file the Studio seed reaches imports through the web-only @/ alias", () => {
  const bad = [];
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue; // an optional file that does not exist
    }
    text.split("\n").forEach((line, i) => {
      if (
        /^\s*(import|export)\b[^;]*from\s+["']@\//.test(line) ||
        /^\s*from\s+["']@\//.test(line)
      ) {
        bad.push(`${relative(root, file)}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(
    bad,
    [],
    `use a relative import in files the Studio seed reaches:\n${bad.join("\n")}`,
  );
});
