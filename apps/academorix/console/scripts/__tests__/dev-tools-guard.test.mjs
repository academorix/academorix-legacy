#!/usr/bin/env node
/*
 * R1-07: the Dev tools drawer (the seed accounts of a test environment: local, dev, previews and
 * staging) is never in a production bundle. The source guard: nothing statically imports
 * `components/dev`; the one door is a dynamic import behind `__DEV_TOOLS__` (vite.config.ts defines
 * it as `false` in a production build, so the import and the drawer are removed); and the
 * seed-account hooks are used by the drawer alone. The build check itself (no drawer, no
 * `console.dev.*` string in a production `dist`) is `scripts/no-dev-tools-in-prod.mjs`, chained
 * onto the build and tested in `no-dev-tools-in-prod.test.mjs`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const files = walk(SRC)
  .filter((f) => !f.startsWith(join(SRC, "build"))) // the build plugins sat beside src/ until owner rule b
  .map((f) => ({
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

test("a dynamic import of components/dev sits behind __DEV_TOOLS__", () => {
  const doors = outside.filter((f) => /import\(\s*["'][^"']*components\/dev\//.test(f.code));
  assert.ok(doors.length > 0, "the sign-in page should open the drawer");
  for (const f of doors) {
    const guard = f.code.search(/__DEV_TOOLS__\s*\?/);
    const door = f.code.search(/import\(\s*["'][^"']*components\/dev\//);
    assert.ok(guard !== -1 && guard < door, `${f.rel}: the import is not behind __DEV_TOOLS__`);
  }
});

test("__DEV_TOOLS__ is only ever read, never set, by the app's sources", () => {
  for (const f of files)
    assert.doesNotMatch(f.code, /__DEV_TOOLS__\s*=[^=]/, `${f.rel} assigns __DEV_TOOLS__`);
});

test("the seed accounts are read by the drawer alone", () => {
  for (const f of outside) {
    assert.doesNotMatch(f.code, /useDemoAccounts\(/, `${f.rel} reads the seed accounts`);
    assert.doesNotMatch(f.code, /useDevSeedSignIn\(/, `${f.rel} signs a seed account in`);
    assert.doesNotMatch(f.code, /["'`]console\.dev\./, `${f.rel} reads a Dev tools string`);
    assert.doesNotMatch(f.code, /mobile\.auth\.devSeed/, `${f.rel} shows the seed list`);
  }
});

test("the drawer holds no seed email of its own", () => {
  for (const f of files.filter((x) => x.rel.startsWith("components/dev/")))
    assert.doesNotMatch(f.code, /["'`][\w.+-]+@[\w-]+\.[a-z]{2,}["'`]/i, f.rel);
});
