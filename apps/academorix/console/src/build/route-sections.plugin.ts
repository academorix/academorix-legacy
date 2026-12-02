// Small lazy modules grouped by route section (bundle budget, row 3.8, ACA-1974).
//
// The console's ~440 chunks are a few big features plus ~290 lazy chunks under 8 KiB gzip: route
// views and the modules two or three of them share. Each file pays its own gzip header, its own
// dictionary (the repeated `import`s and helper names compress once per file, not once per
// bundle) and a module wrapper. This puts the lazy modules of one section (`money`, `people`,
// `schedule`, `settings` ...) into one chunk per section, split at a size cap so the first visit
// to a section stays small.
//
// A module joins a section only when every lazy entry that reaches it is in that section. A
// module two sections share stays where Rolldown puts it (a shared chunk): grouping it into
// either section would make that section import the other, and the sections would load each
// other (a first try, grouping by the module's own folder, made every route load ~290 chunks).
// With that rule a section chunk imports only shared chunks and itself.
//
// What it never does: move a module the first load needs (it walks the static imports of the
// entry module and leaves everything on that walk alone), or merge a feature that has its own
// chunk (a module over `maxModuleSize`, every node_modules module; the vendor group in
// vite.config.ts and the lazy features keep their shape).

/** The part of Rolldown's module info this reads. */
export interface ModuleGraphNode {
  importedIds: readonly string[];
  dynamicallyImportedIds: readonly string[];
}

/** `getModuleInfo`, as Rolldown hands it to a chunking function. */
export type ModuleGraph = (id: string) => ModuleGraphNode | null | undefined;

/**
 * Directories under `components/dashboard/` merged under one section name: the 40-odd small ones
 * would each be a chunk of a few KiB again. A directory not listed is its own section.
 */
const SECTION_OF_DIR: Readonly<Record<string, string>> = {
  // money
  commerce: "money",
  "finance-ops": "money",
  memberships: "money",
  plan: "money",
  // people
  athletes: "people",
  families: "people",
  staff: "people",
  people: "people",
  "player-card": "people",
  enrollment: "people",
  rosters: "people",
  teams: "people",
  trials: "people",
  // schedule and the desk
  schedule: "schedule",
  attendance: "schedule",
  registers: "schedule",
  "front-desk": "schedule",
  "private-sessions": "schedule",
  facilities: "schedule",
  // health and safety
  care: "health",
  safety: "health",
  footbar: "health",
  // development
  development: "development",
  competition: "development",
  video: "development",
  // academy set-up
  setup: "settings",
  settings: "settings",
  security: "settings",
  apps: "settings",
  audit: "settings",
  regions: "settings",
  branch: "settings",
  // communication
  community: "comms",
  marketing: "comms",
  notifications: "comms",
  assistant: "comms",
  help: "comms",
  announcements: "comms",
};

/** The views that sit directly in `components/dashboard/`, by the section they belong to. */
const SECTION_OF_VIEW: Readonly<Record<string, string>> = {
  "announcements-view": "comms",
  "athletes-view": "people",
  "coach-dashboard": "overview",
  "finance-view": "money",
  "my-notifications-view": "comms",
  "my-profile-view": "settings",
  "overview-view": "overview",
  "schedule-view": "schedule",
  "season-detail-view": "schedule",
  "seasons-view": "schedule",
  "sports-settings-view": "settings",
  "staff-view": "people",
  "structure-view": "settings",
  "teams-view": "people",
};

/**
 * Directories that are plumbing or features with a chunk of their own: never a section (the venue
 * editor and its map, the Studio and the website editor are loaded whole or not at all).
 */
const NO_SECTION = new Set([
  "bulk",
  "crud",
  "drawer",
  "filters",
  "flows",
  "layout",
  "map",
  "pickers",
  "refine",
  "tenancy",
  "workspace",
  "venue",
  "studio",
  "website",
  "platform",
]);

const SRC = "/apps/academorix/console/src/";

/**
 * The shared packages the console's parts moved to (ACA-2653 R1): their lazy modules are grouped by section like the
 * console's own were (the moved KPI tile, date words, confirm dialog ...), else each one a section shares with no
 * other would be a chunk of its own again. Only these two; any other package keeps the shape its build gives it.
 */
const SHARED_SRC = ["/packages/platform/web-ui/src/", "/packages/platform/console-kit/src/"];

/** Whether a module is the console's own source or one of the shared packages' (never a dependency). */
const isOwnSource = (id: string) => id.includes(SRC) || SHARED_SRC.some((dir) => id.includes(dir));

/** The section a lazy entry module belongs to, or null (plumbing, a feature, or not a route). */
export function sectionOf(id: string): string | null {
  const path = id.split("?")[0]!.replace(/\\/g, "/");
  const at = path.lastIndexOf(SRC);
  if (at < 0 || path.includes("/node_modules/")) return null;
  const parts = path.slice(at + SRC.length).split("/");
  if (parts[0] === "routes") return "routes";
  if (parts[0] !== "components") return null;
  const area = parts[1];
  if (!area || parts.length < 3) return null;
  if (area !== "dashboard") return NO_SECTION.has(area) ? null : `area-${area}`;
  if (parts.length === 3) {
    const view = SECTION_OF_VIEW[parts[2]!.replace(/\.[a-z]+$/, "")];
    return view ?? null;
  }
  const dir = parts[2]!;
  if (NO_SECTION.has(dir)) return null;
  return SECTION_OF_DIR[dir] ?? `dashboard-${dir}`;
}

/** The ids reachable from `roots` through static imports, not entering `stop`. */
function staticClosure(
  graph: ModuleGraph,
  roots: Iterable<string>,
  stop?: ReadonlySet<string>,
): Set<string> {
  const seen = new Set<string>();
  const stack = [...roots];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id) || stop?.has(id)) continue;
    seen.add(id);
    for (const next of graph(id)?.importedIds ?? []) if (!seen.has(next)) stack.push(next);
  }
  return seen;
}

/** Per lazy module, the sections of the lazy entries that reach it (null: an entry no section owns). */
export function sectionsReaching(
  graph: ModuleGraph,
  firstLoad: ReadonlySet<string>,
  /** The one first-load module whose dynamic imports are the routes (`app/router.tsx`). */
  router: string,
): Map<string, Set<string | null>> {
  const reaching = new Map<string, Set<string | null>>();
  const entries = new Map<string, string | null>();
  const queue: string[] = [];
  const enter = (target: string, section: string | null) => {
    if (firstLoad.has(target)) return;
    // Seen from two importers: one that blocks wins (null), so a lazy module the first load asks
    // for outside the router (a purge helper, a dialog) never rides with a section.
    if (entries.has(target)) {
      if (entries.get(target) !== section) entries.set(target, null);
      return;
    }
    entries.set(target, section);
    queue.push(target);
  };
  for (const id of firstLoad)
    for (const target of graph(id)?.dynamicallyImportedIds ?? [])
      enter(target, id === router ? sectionOf(target) : null);
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i]!;
    const section = entries.get(entry) ?? null;
    for (const id of staticClosure(graph, [entry], firstLoad)) {
      let set = reaching.get(id);
      if (!set) reaching.set(id, (set = new Set()));
      set.add(section);
      // A lazy import from inside a section: that target is an entry of the same kind as any other.
      for (const target of graph(id)?.dynamicallyImportedIds ?? [])
        enter(target, sectionOf(target));
    }
  }
  return reaching;
}

/**
 * A chunk-naming function for lazy modules: `route-<section>` for the modules only one section's
 * routes reach, null for the rest. `entry` is the first load's entry module, `router` the module
 * holding the routes' `lazy(() => import(...))`.
 */
export function routeSectionChunks(entry: string, router: string) {
  let reaching: Map<string, Set<string | null>> | null = null;
  const name = (id: string, graph: ModuleGraph): string | null => {
    if (id.includes("/node_modules/") || id.startsWith("\0") || !isOwnSource(id)) return null;
    if (!reaching) {
      const firstLoad = staticClosure(graph, [entry]);
      reaching = sectionsReaching(graph, firstLoad, router);
    }
    const sections = reaching.get(id);
    if (!sections || sections.size !== 1) return null;
    const [only] = sections;
    return only ? `route-${only}` : null;
  };
  /** Forget the map: the next build reads the module graph again (Vite watch mode). */
  const reset = () => {
    reaching = null;
  };
  return Object.assign(name, { reset });
}
