// One MapLibre core in the console bundle (fix28, 27 Nov 2026; bundle budget, row 3.8).
//
// Since 6.13, MapLibre's dist/ ships the map (`maplibre-gl.mjs`) and its worker
// (`maplibre-gl-worker.mjs`) as two self-contained bundles; `maplibre-gl-shared.mjs` is an empty
// placeholder. Built from dist/, the console carried the core twice (~140 KiB gzip). The console
// build bundles MapLibre's own sources instead (the package ships src/ with its codegen
// committed; vite.config.ts `maplibreWorker`): the map chunk and the worker chunk then import the
// modules both use from shared chunks, so the core is emitted once.
//
// `maplibreBundleProblems` is the build guard: vite.config.ts fails the build when it names a problem.

/** A dist/ bundle of MapLibre (map or worker). Built from these, the core is in the bundle twice. */
const MAPLIBRE_DIST = /[\\/]maplibre-gl[\\/]dist[\\/][^\\/]+\.mjs$/;
/** A MapLibre source module. */
const MAPLIBRE_SRC = /[\\/]maplibre-gl[\\/]src[\\/]/;

/** A MapLibre TypeScript source module (compiled with MapLibre's own settings). */
export const isMaplibreSource = (id: string) => MAPLIBRE_SRC.test(id) && id.endsWith(".ts");

/** The chunk name vite.config.ts gives MapLibre's worker. */
export const MAPLIBRE_WORKER_CHUNK = "maplibre-gl-worker";

/** What the guard reads of one output chunk (Rollup / Rolldown `OutputChunk`). */
export interface GuardChunk {
  type: string;
  name?: string;
  imports?: readonly string[];
  moduleIds?: readonly string[];
}

const shortId = (id: string) => id.replace(/^.*[\\/]node_modules[\\/]/, "");

/**
 * Why the bundle does not carry exactly one MapLibre core (empty when it does):
 *   - a module comes from maplibre-gl/dist/ (the source route stopped applying: two copies again);
 *   - a MapLibre source module is in more than one chunk;
 *   - MapLibre is in the bundle but its worker chunk is not;
 *   - the worker chunk, or a chunk it imports, carries anything but node_modules code and the
 *     bundler's runtime helpers (the worker would load and run app code).
 */
export function maplibreBundleProblems(bundle: Record<string, GuardChunk>): string[] {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  const chunks = Object.entries(bundle).filter(([, c]) => c.type === "chunk");
  for (const [file, c] of chunks)
    for (const id of c.moduleIds ?? []) {
      if (MAPLIBRE_DIST.test(id)) problems.push(`${file} bundles ${shortId(id)}`);
      if (!MAPLIBRE_SRC.test(id)) continue;
      const other = seen.get(id);
      if (other !== undefined && other !== file)
        problems.push(`${shortId(id)} is in ${other} and ${file}`);
      seen.set(id, file);
    }
  const worker = chunks.find(([, c]) => c.name === MAPLIBRE_WORKER_CHUNK);
  if (!worker) {
    if (seen.size > 0)
      problems.push(`MapLibre is in the bundle without a ${MAPLIBRE_WORKER_CHUNK} chunk`);
    return problems;
  }
  const stack = [worker[0]];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    const c = bundle[file];
    for (const id of c?.moduleIds ?? [])
      if (!id.startsWith("\0") && !/[\\/]node_modules[\\/]/.test(id))
        problems.push(`the worker loads ${file}, which carries ${id}`);
    stack.push(...(c?.imports ?? []));
  }
  return problems;
}

// MLT tiles (console bundle diet 22c). MapLibre decodes MapLibre Tile (MLT) vector tiles with
// `@maplibre/mlt` (≈18.5 KiB gzip of the shared map / worker chunks), and only for a source whose
// style says `encoding: "mlt"`. The console's maps use MVT tiles (CARTO's styles, or our own
// OpenStreetMap styles, `components/dashboard/map/map-style.ts`), which MapLibre decodes with
// `@mapbox/vector-tile` over `pbf`. The build resolves `@maplibre/mlt` to the stub below: an MLT
// source would fail to parse its tiles (MapLibre reports a tile error) instead of drawing them.
// `mltProblems` is the build guard: the real decoder must not ship, the stub must stand in its
// place, and the MVT decoder must be in the worker's graph.

/** The package MapLibre's MLT tiles are decoded with (imported by `src/source/vector_tile_mlt.ts`). */
export const MLT_PACKAGE = "@maplibre/mlt";

/** The module id the build gives `@maplibre/mlt` (virtual: no app code reaches the worker). */
export const NO_MLT_ID = "\0virtual:maplibre-no-mlt";

/** What an MLT tile fails with in the console. */
export const MLT_UNSUPPORTED =
  "MLT vector tiles are not built into the Academorix console: its maps use MVT tiles";

/**
 * The stub: what `vector_tile_mlt.ts` imports at runtime (its other imports are types). The geometry
 * types keep `@maplibre/mlt`'s values; decoding a tile throws.
 */
export const NO_MLT_MODULE = [
  "export const GEOMETRY_TYPE = Object.freeze({ POINT: 0, LINESTRING: 1, POLYGON: 2, MULTIPOINT: 3, MULTILINESTRING: 4, MULTIPOLYGON: 5 });",
  `export function decodeTile() { throw new Error(${JSON.stringify(MLT_UNSUPPORTED)}); }`,
].join("\n");

/** Whether an import is MapLibre's own import of the MLT decoder (only that one is stubbed). */
export const isMltImport = (id: string, importer: string | undefined) =>
  id === MLT_PACKAGE && importer !== undefined && isMaplibreSource(importer);

const MLT_MODULE = /[\\/]@maplibre[\\/]mlt[\\/]/;
/** MapLibre's MVT decoder: the vector-tile reader over pbf (`vector_tile_worker_source.ts`). */
const MVT_DECODER = [/[\\/]@mapbox[\\/]vector-tile[\\/]/, /[\\/]node_modules[\\/]pbf[\\/]/];

/**
 * Why the bundle's tile decoding is not "MVT only" (empty when it is):
 *   - a module of `@maplibre/mlt` is in the bundle (the stub stopped applying);
 *   - MapLibre is in the bundle, but its worker's graph lacks the stub or the MVT decoder.
 */
export function mltProblems(bundle: Record<string, GuardChunk>): string[] {
  const problems: string[] = [];
  const chunks = Object.entries(bundle).filter(([, c]) => c.type === "chunk");
  for (const [file, c] of chunks)
    for (const id of c.moduleIds ?? [])
      if (MLT_MODULE.test(id))
        problems.push(
          `${file} bundles ${shortId(id)} (the MLT decoder: the console's tiles are MVT)`,
        );
  const worker = chunks.find(([, c]) => c.name === MAPLIBRE_WORKER_CHUNK);
  if (!worker) return problems;
  const ids = new Set<string>();
  const stack = [worker[0]];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const file = stack.pop();
    if (file === undefined || visited.has(file)) continue;
    visited.add(file);
    const c = bundle[file];
    for (const id of c?.moduleIds ?? []) ids.add(id);
    stack.push(...(c?.imports ?? []));
  }
  const has = (re: RegExp) => [...ids].some((id) => re.test(id));
  if (!ids.has(NO_MLT_ID))
    problems.push(`the worker does not carry the ${MLT_PACKAGE} stub (${NO_MLT_ID})`);
  for (const re of MVT_DECODER)
    if (!has(re)) problems.push(`the worker cannot decode MVT tiles: no module matches ${re}`);
  return problems;
}
