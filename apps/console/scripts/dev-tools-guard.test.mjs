#!/usr/bin/env node
/*
 * R1-07: the Dev tools drawer (the seed accounts of a local build) is never in a production bundle.
 * The source guard: nothing statically imports `components/dev`; the one door is a dynamic import
 * behind `import.meta.env.DEV` (which the build turns into `false`, so the import and the drawer
 * are removed); and the seed-account hook is used by the drawer alone. The build check itself
 * (no "Dev tools" chunk, no seed email in `dist`) belongs to the bundle gate.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const files = walk(SRC).map((f) => ({
  rel: relative(SRC, f).split(sep).join("/"),
  code: readFileSync(f, "utf8"),
}));
const outside = files.filter((f) => !f.rel.startsWith("components/dev/"));

test("nothing outside components/dev imports it statically", () => {
  for (const f of outside)
    assert.doesNotMatch(
      f.code,
      /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["'][^"']*components\/dev\//,
      `${f.rel} imports components/dev statically`,
    );
});

test("the production entry does not reach components/dev by a static import", () => {
  for (const entry of ["main.tsx", "app/router.tsx", "app/root.tsx"]) {
    const f = files.find((x) => x.rel === entry);
    if (f) assert.doesNotMatch(f.code, /from\s*["'][^"']*components\/dev/, entry);
  }
});

test("a dynamic import of components/dev sits behind import.meta.env.DEV", () => {
  const doors = outside.filter((f) => /import\(\s*["'][^"']*components\/dev\//.test(f.code));
  assert.ok(doors.length > 0, "the sign-in page should open the drawer");
  for (const f of doors) {
    const guard = f.code.search(/import\.meta\.env\.DEV\s*\?/);
    const door = f.code.search(/import\(\s*["'][^"']*components\/dev\//);
    assert.ok(guard !== -1 && guard < door, `${f.rel}: the import is not behind DEV`);
  }
});

test("the seed accounts are read by the drawer alone", () => {
  for (const f of outside) {
    assert.doesNotMatch(f.code, /useDemoAccounts\(/, `${f.rel} reads the seed accounts`);
    assert.doesNotMatch(f.code, /mobile\.auth\.devSeed/, `${f.rel} shows the seed list`);
  }
});

test("the drawer holds no seed email of its own", () => {
  for (const f of files.filter((x) => x.rel.startsWith("components/dev/")))
    assert.doesNotMatch(f.code, /["'`][\w.+-]+@[\w-]+\.[a-z]{2,}["'`]/i, f.rel);
});
