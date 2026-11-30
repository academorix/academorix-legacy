/** One MapLibre core in the console bundle: the build guard (src/build/maplibre-core.plugin.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { maplibreBundleProblems } from "../../src/build/maplibre-core.plugin.ts";

const ml = "/repo/node_modules/.pnpm/maplibre-gl@6.18.0/node_modules/maplibre-gl";
const dep =
  "/repo/node_modules/.pnpm/maplibre-gl@6.18.0/node_modules/@mapbox/point-geometry/index.js";
const chunk = (name, moduleIds, imports = []) => ({ type: "chunk", name, moduleIds, imports });

/** The shape the source build gives: map and worker import one shared core chunk. */
const good = () => ({
  "assets/venue-map-a.js": chunk(
    "venue-map",
    [
      `${ml}/src/ui/map.ts`,
      "/repo/apps/academorix/console/src/components/dashboard/map/venue-map.tsx",
    ],
    ["assets/tile_cache-b.js", "assets/ui-kit-c.js"],
  ),
  "assets/maplibre-gl-worker-d.js": chunk(
    "maplibre-gl-worker",
    [`${ml}/src/source/worker.ts`],
    ["assets/tile_cache-b.js"],
  ),
  "assets/tile_cache-b.js": chunk("tile_cache", [
    `${ml}/src/source/tile_cache.ts`,
    dep,
    "\0rolldown/runtime.js",
  ]),
  "assets/ui-kit-c.js": chunk("ui-kit", ["/repo/node_modules/@heroui/react/dist/index.js"]),
  "assets/index.css": { type: "asset" },
});

test("one core, shared by the map and its worker: no problem", () => {
  assert.deepEqual(maplibreBundleProblems(good()), []);
});

test("a bundle without MapLibre: no problem", () => {
  assert.deepEqual(
    maplibreBundleProblems({
      "assets/index-a.js": chunk("index", ["/repo/apps/academorix/console/src/main.tsx"]),
    }),
    [],
  );
});

test("built from dist/ (two self-contained copies): fails", () => {
  const b = {
    "assets/venue-map-a.js": chunk("venue-map", [`${ml}/dist/maplibre-gl.mjs`]),
    "assets/maplibre-gl-worker-d.js": chunk("maplibre-gl-worker", [
      `${ml}/dist/maplibre-gl-worker.mjs`,
    ]),
  };
  const problems = maplibreBundleProblems(b);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /maplibre-gl\/dist\/maplibre-gl\.mjs/);
  assert.match(problems[1], /maplibre-gl-worker\.mjs/);
});

test("a source module in two chunks: fails", () => {
  const b = good();
  b["assets/maplibre-gl-worker-d.js"].moduleIds.push(`${ml}/src/source/tile_cache.ts`);
  assert.match(maplibreBundleProblems(b).join("\n"), /tile_cache\.ts is in/);
});

test("the worker reaching app code: fails", () => {
  const b = good();
  b["assets/tile_cache-b.js"].imports = ["assets/venue-map-a.js"];
  assert.match(maplibreBundleProblems(b).join("\n"), /the worker loads assets\/venue-map-a\.js/);
});

test("MapLibre without its worker chunk: fails", () => {
  const b = good();
  delete b["assets/maplibre-gl-worker-d.js"];
  assert.match(maplibreBundleProblems(b).join("\n"), /without a maplibre-gl-worker chunk/);
});
