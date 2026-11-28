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
