/**
 * MapLibre's MLT tile decoder stays out of the console build (src/build/maplibre-core.plugin.ts `NO_MLT_MODULE`,
 * `mltProblems`; console bundle diet 22c): the maps use MVT tiles, and MVT still decodes.
 */
import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  isMltImport,
  MAPLIBRE_WORKER_CHUNK,
  MLT_PACKAGE,
  MLT_UNSUPPORTED,
  mltProblems,
  NO_MLT_ID,
  NO_MLT_MODULE,
} from "../../src/build/maplibre-core.plugin.ts";

const ml = "/repo/node_modules/.pnpm/maplibre-gl@6.18.0/node_modules";
const chunk = (name, moduleIds, imports = []) => ({ type: "chunk", name, moduleIds, imports });

/** The installed maplibre-gl (the console's own dependency) and the folder its dependencies sit in. */
const maplibreRoot = realpathSync(
  fileURLToPath(new URL("../../node_modules/maplibre-gl", import.meta.url)),
);
const beside = (path) => pathToFileURL(join(maplibreRoot, "..", path)).href;

/** The shape the source build gives: the stub and the MVT reader in the worker's graph. */
const good = () => ({
  "assets/venue-map-a.js": chunk(
    "venue-map",
    [`${ml}/maplibre-gl/src/ui/map.ts`],
    ["assets/tile_cache-b.js"],
  ),
  [`assets/${MAPLIBRE_WORKER_CHUNK}-d.js`]: chunk(
    MAPLIBRE_WORKER_CHUNK,
    [`${ml}/maplibre-gl/src/source/worker.ts`],
    ["assets/tile_cache-b.js"],
  ),
  "assets/tile_cache-b.js": chunk("tile_cache", [
    `${ml}/maplibre-gl/src/source/vector_tile_mlt.ts`,
    NO_MLT_ID,
    `${ml}/@mapbox/vector-tile/index.js`,
    `${ml}/pbf/index.js`,
  ]),
});

test("the stub in place of @maplibre/mlt and the MVT reader in the worker: no problem", () => {
  assert.deepEqual(mltProblems(good()), []);
});

test("a bundle without MapLibre: no problem", () => {
  assert.deepEqual(
    mltProblems({ "assets/index-a.js": chunk("index", ["/repo/src/main.tsx"]) }),
    [],
  );
});

test("the real MLT decoder in the bundle: fails", () => {
  const b = good();
  b["assets/tile_cache-b.js"].moduleIds.push(`${ml}/@maplibre/mlt/dist/mltDecoder.js`);
  assert.match(mltProblems(b).join("\n"), /bundles @maplibre\/mlt\/dist\/mltDecoder\.js/);
});

test("the worker without the stub, or without the MVT reader: fails", () => {
  const noStub = good();
  noStub["assets/tile_cache-b.js"].moduleIds = noStub["assets/tile_cache-b.js"].moduleIds.filter(
    (id) => id !== NO_MLT_ID,
  );
  assert.match(mltProblems(noStub).join("\n"), /does not carry the @maplibre\/mlt stub/);
  for (const gone of ["@mapbox/vector-tile", "pbf"]) {
    const b = good();
    b["assets/tile_cache-b.js"].moduleIds = b["assets/tile_cache-b.js"].moduleIds.filter(
      (id) => !id.includes(`/${gone}/`),
    );
    assert.match(mltProblems(b).join("\n"), /cannot decode MVT tiles/, gone);
  }
});

test("only MapLibre's own import of the MLT decoder is stubbed", () => {
  assert.equal(isMltImport(MLT_PACKAGE, `${ml}/maplibre-gl/src/source/vector_tile_mlt.ts`), true);
  assert.equal(isMltImport(MLT_PACKAGE, "/repo/apps/academorix/console/src/functions/x.ts"), false);
  assert.equal(isMltImport(MLT_PACKAGE, undefined), false);
  assert.equal(isMltImport("@maplibre/vt-pbf", `${ml}/maplibre-gl/src/source/x.ts`), false);
});

test("the stub keeps @maplibre/mlt's geometry types and refuses to decode", async () => {
  const stub = await import(`data:text/javascript,${encodeURIComponent(NO_MLT_MODULE)}`);
  const real = await import(beside("@maplibre/mlt/dist/vector/geometry/geometryType.js"));
  for (const name of [
    "POINT",
    "LINESTRING",
    "POLYGON",
    "MULTIPOINT",
    "MULTILINESTRING",
    "MULTIPOLYGON",
  ])
    assert.equal(stub.GEOMETRY_TYPE[name], real.GEOMETRY_TYPE[name], name);
  assert.throws(() => stub.decodeTile(new Uint8Array(4)), { message: MLT_UNSUPPORTED });
});

test("MVT tiles still decode, through the reader MapLibre's worker uses for every non-MLT source", async () => {
  // The worker's branch, as installed: MLT only for `encoding: "mlt"`, MVT (vector-tile over pbf) otherwise.
  const worker = readFileSync(
    join(maplibreRoot, "src", "source", "vector_tile_worker_source.ts"),
    "utf8",
  );
  assert.match(
    worker,
    /params\.encoding !== 'mlt'\s*\?\s*new VectorTile\(new PbfReader\(rawData\)\)/,
  );
  const mlt = readFileSync(join(maplibreRoot, "src", "source", "vector_tile_mlt.ts"), "utf8");
  const runtime = /import \{([^}]*)\} from '@maplibre\/mlt'/.exec(mlt)?.[1] ?? "";
  // vector_tile_mlt.ts reads nothing else of @maplibre/mlt at runtime (the rest are types).
  assert.deepEqual(
    runtime
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("type "))
      .sort(),
    ["GEOMETRY_TYPE", "decodeTile"],
  );

  const { fromVectorTileJs } = await import(beside("@maplibre/vt-pbf/dist/index.es.js"));
  const { VectorTile } = await import(beside("@mapbox/vector-tile/index.js"));
  const { PbfReader } = await import(beside("pbf/index.js"));
  const feature = {
    type: 1,
    id: 7,
    properties: { name: "Pitch A" },
    loadGeometry: () => [[{ x: 2048, y: 1024 }]],
  };
  const tile = fromVectorTileJs({
    layers: {
      venues: { name: "venues", version: 2, extent: 4096, length: 1, feature: () => feature },
    },
  });
  const decoded = new VectorTile(new PbfReader(tile));
  const venue = decoded.layers.venues.feature(0);
  assert.equal(venue.type, 1);
  assert.equal(venue.properties.name, "Pitch A");
  const [[point]] = venue.loadGeometry();
  assert.deepEqual([point.x, point.y], [2048, 1024]);
});

test("the build resolves MapLibre's MLT import to the stub and runs the guard", () => {
  const config = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /if \(build && isMltImport\(id, importer\)\) return NO_MLT_ID;/);
  assert.match(config, /if \(id === NO_MLT_ID\) return NO_MLT_MODULE;/);
  assert.match(config, /const mlt = mltProblems\(bundle\);/);
});
