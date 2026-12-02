import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * three.js arrives with the 3D view and never with Venue's first page (ADR 0079 decision 3, the app's own budget):
 * only the three `*-3d-pane.tsx` files import the scene package's values, and each is reached through `lazy()` from
 * its `*-3d.tsx` twin. Everywhere else the scene package is imported as TYPES (erased at build). A source pin: the
 * views need the whole app to render.
 */
const SRC = fileURLToPath(new URL("../", import.meta.url));
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const code = (file: string): string =>
  readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");
const rel = (file: string): string => relative(SRC, file).split(sep).join("/");

/** The scene's own modules: three.js and the package's `/scene` entry (the package root is pure shape rules). */
const SCENE = /^(three(\/.*)?|@academorix\/venue\/scene)$/;

/** The specifiers a file imports or re-exports as VALUES (`import type` and `export type` are erased at build). */
const valueImports = (text: string): string[] =>
  [...text.matchAll(/\b(?:import|export)\s+(type\s+)?[^;]*?\bfrom\s*["']([^"']+)["']/g)]
    .filter((m) => !m[1])
    .map((m) => m[2] ?? "");

test("only the 3D panes import three.js or the scene package as values", () => {
  const panes = new Set<string>();
  for (const file of walk(SRC)) {
    if (valueImports(code(file)).some((s) => SCENE.test(s))) panes.add(rel(file));
  }
  assert.deepEqual([...panes].sort(), [
    "components/live/live-3d-pane.tsx",
    "components/plan/venue-3d-pane.tsx",
    "components/wall/wall-3d-pane.tsx",
  ]);
});

test("each 3D pane is reached through lazy() from its twin, and nothing else imports it", () => {
  for (const [twin, pane] of [
    ["components/live/live-3d.tsx", "live-3d-pane"],
    ["components/plan/venue-3d.tsx", "venue-3d-pane"],
    ["components/wall/wall-3d.tsx", "wall-3d-pane"],
  ] as const) {
    assert.match(
      code(join(SRC, twin)),
      new RegExp(`lazy\\(\\(\\) => import\\("\\./${pane}"\\)\\)`),
      twin,
    );
  }
  for (const file of walk(SRC)) {
    const specifiers = valueImports(code(file));
    for (const pane of ["live-3d-pane", "venue-3d-pane", "wall-3d-pane"])
      assert.equal(
        specifiers.some((s) => s.endsWith(`/${pane}`)),
        false,
        `${rel(file)} imports ${pane} statically`,
      );
  }
});

test("the app's first-load files name the scene package only as a type", () => {
  for (const file of ["main.tsx", "app/root.tsx", "app/router.tsx", "app/providers.tsx"]) {
    assert.equal(
      valueImports(code(join(SRC, file))).some((s) => SCENE.test(s)),
      false,
      file,
    );
  }
});
