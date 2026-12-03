/*
 * No Venue code in the console (ADR 0079 decision 6, ui.md 5k): the source guard (package.json, imports, the old
 * folder), the rule that finds a product's modules in a built chunk (by module path, never by chunk name), and the
 * build's record of them. The budget script fails a build whose record is missing or not empty
 * (packages/academorix/cli/__tests__/check/console-bundle-budget.test.mjs).
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { describeBundle } from "../../src/build/bundle-meta.plugin.ts";
import {
  importSpecifiers,
  listedProductPackages,
  PRODUCT_GUARDS,
  productImports,
  productModules,
} from "../../src/build/product-guards.ts";

const CONSOLE = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(CONSOLE, "src");

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "node_modules"
        ? []
        : walk(join(dir, e.name))
      : /\.(ts|tsx|mts|mjs|js|jsx)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

test("every product row names its dependencies, specifiers, old folders and module paths", () => {
  assert.ok(PRODUCT_GUARDS.some((g) => g.id === "venue"));
  for (const g of PRODUCT_GUARDS) {
    for (const list of [g.dependencies, g.specifiers, g.folders, g.modulePaths])
      assert.ok(list.length > 0, g.id);
    for (const p of g.modulePaths)
      assert.match(p, /^\/.*\/$/, `${g.id}: ${p} is a folder fragment`);
  }
});

test("the console's package.json lists no package of a product app", () => {
  const pkg = JSON.parse(readFileSync(join(CONSOLE, "package.json"), "utf8"));
  assert.deepEqual(listedProductPackages(pkg), []);
});

test("no console file imports a product app's package (src and the Worker alike)", () => {
  const offences = walk(SRC).flatMap((file) =>
    productImports(readFileSync(file, "utf8")).map(
      (line) => `${relative(CONSOLE, file).split(sep).join("/")} imports ${line}`,
    ),
  );
  assert.deepEqual(offences, []);
});

test("a product's old folder in the console does not exist", () => {
  for (const g of PRODUCT_GUARDS)
    for (const folder of g.folders)
      assert.equal(existsSync(join(SRC, folder)), false, `${g.id}: src/${folder} is back`);
});

test("the source rules catch a planted dependency and a planted import, in every spelling", () => {
  assert.deepEqual(
    listedProductPackages({
      dependencies: { react: "1", three: "1" },
      devDependencies: { "@types/three": "1" },
      peerDependencies: { "@academorix/venue": "workspace:^" },
    }),
    ["venue: three", "venue: @types/three", "venue: @academorix/venue"],
  );
  for (const code of [
    'import * as THREE from "three";',
    'import { Mesh } from "three/src/objects/Mesh.js";',
    'export { x } from "@academorix/venue/scene";',
    'const m = await import("@academorix/venue");',
    'import "three";',
    "const t = require('three');",
    "import type { VenueView } from '@academorix/venue/scene';",
  ])
    assert.equal(productImports(code).length, 1, code);
});

test("the source rules leave look-alikes alone", () => {
  for (const code of [
    'import { Map } from "maplibre-gl";',
    'import x from "three-mesh-bvh";',
    'import y from "@academorix/venues";',
    'import z from "@academorix/venue-ish";',
    'import { LazyVenueMap } from "../map/venue-map";',
    'const s = "three";',
    "// import three from 'three';",
    '/* export * from "@academorix/venue/scene"; */',
    '/*\n * the Pane is `lazy(() => import("three"))`: a docblock, not code\n */',
  ])
    assert.deepEqual(productImports(code), [], code);
  assert.deepEqual(importSpecifiers('import a from "a"; import("b"); require("c"); import "d";'), [
    "a",
    "b",
    "c",
    "d",
  ]);
  assert.deepEqual(
    productImports('import x from "three-mesh-bvh"; import y from "@academorix/venues";'),
    [],
  );
});

test("a built module is a product's by its PATH: the package, the app, the old folder or three.js", () => {
  const held = [
    "/repo/packages/venue/venue/src/core/scene/index.ts",
    "/repo/apps/academorix/venue/src/screens/live.tsx",
    "/repo/apps/academorix/console/src/components/dashboard/venue/live/venue-live-view.tsx",
    "/repo/node_modules/.pnpm/three@0.187.0/node_modules/three/build/three.module.js",
    "C:\\repo\\node_modules\\three\\build\\three.core.js",
  ];
  assert.equal(productModules(held).length, held.length);
  assert.deepEqual(productModules([...held, ...held]).length, held.length, "no repeats");
});

test("the console's own map and look-alike names pass: a chunk NAME proves nothing", () => {
  assert.deepEqual(
    productModules([
      "/repo/apps/academorix/console/src/components/dashboard/map/venue-map.tsx",
      "/repo/apps/academorix/console/src/components/dashboard/vision/cameras/venue-cameras-view.tsx",
      "/repo/node_modules/.pnpm/three-mesh-bvh@1.0.0/node_modules/three-mesh-bvh/src/index.js",
      "/repo/node_modules/.pnpm/maplibre-gl@5.0.0/node_modules/maplibre-gl/dist/maplibre-gl.js",
      "/repo/packages/platform/web-ui/src/core/states/state-page.tsx",
      "\0virtual:catalog-part/venue/en",
    ]),
    [],
  );
});

const chunk = (moduleIds, extra = {}) => ({
  type: "chunk",
  isEntry: false,
  imports: [],
  dynamicImports: [],
  moduleIds,
  ...extra,
});

test("the build records the product modules of every chunk, and nothing when it is clean", () => {
  const clean = describeBundle({
    "assets/index-aaaaaaaa.js": chunk(["/repo/apps/academorix/console/src/main.tsx"], {
      isEntry: true,
    }),
    "assets/venue-map-bbbbbbbb.js": chunk([
      "/repo/apps/academorix/console/src/components/dashboard/map/venue-map.tsx",
    ]),
  });
  assert.deepEqual(clean.productModules, []);
  const leaked = describeBundle({
    "assets/index-aaaaaaaa.js": chunk(["/repo/apps/academorix/console/src/main.tsx"], {
      isEntry: true,
    }),
    "assets/chunk-cccccccc.js": chunk([
      "/repo/packages/venue/venue/src/core/scene/index.ts",
      "/repo/node_modules/.pnpm/three@0.187.0/node_modules/three/build/three.module.js",
    ]),
    "assets/chunk-dddddddd.js": chunk(["/repo/packages/venue/venue/src/core/scene/index.ts"]),
  });
  assert.deepEqual(leaked.productModules, [
    "/repo/node_modules/.pnpm/three@0.187.0/node_modules/three/build/three.module.js",
    "/repo/packages/venue/venue/src/core/scene/index.ts",
  ]);
});

test("the console build chains the product record into the budget it already runs", () => {
  const pkg = JSON.parse(readFileSync(join(CONSOLE, "package.json"), "utf8"));
  assert.match(pkg.scripts.build, /check console-budget$/);
  const budget = readFileSync(
    join(
      CONSOLE,
      "../../../packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs",
    ),
    "utf8",
  );
  assert.match(budget, /productProblems\(meta\)/);
  assert.match(budget, /failures\.push\(`product apps: \$\{p\}`\)/);
});
