// Academorix file contract:
// Purpose: plans and applies the products pass of the services: every Encore service moves from services/<domain>/<service> to services/<product>/<service>, the shared services/lib becomes services/platform/service-kit, every code file in a kind folder takes its kind suffix (<name>.<kind>.ts), and every test sits in a __tests__/ folder.
// Boundary: whole-file moves through the shared move engine (git mv, every relative import, re-export, dynamic import and vi.mock rewritten, folder readers and path strings followed); the plan is data (units and per-service renames) that --apply replays and is idempotent; nothing but the files named in the plan moves, and a path that is already in place is skipped.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (sections 3, 7 and 11), packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIND_FOLDERS, OWNER_MOVES } from "../../../config/structure/layout-rules.config.mjs";
import { productKeys, productOfUnits } from "./layout-units.function.mjs";
import {
  applyPlan,
  applyStringPaths,
  planMove,
  unitFiles,
  verifyResolves,
} from "./move-engine.function.mjs";
import { readerEdits } from "./services-apply.function.mjs";
import { repairRelativeReads } from "./services-reads.function.mjs";
import { listServices } from "./services-plan.function.mjs";
import { repairStaleReferences } from "./stale-paths.function.mjs";
import { isFrozenRecordPath } from "./migration-record.function.mjs";

/** The shared code of the services: it is no service, so it sits in the platform product under a name that says what it is. */
export const SERVICE_KIT_FROM = "services/lib";
export const SERVICE_KIT_TO = "services/platform/service-kit";

/** Files at the services root that take the name the standard gives them: a Vitest config is `vitest.config.ts` (the unit-file rule). */
export const UNIT_FILE_MOVES = [
  { from: "services/vite.config.ts", to: "services/vitest.config.ts" },
];

const CODE = /\.[cm]?[jt]sx?$/;
const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const SUPPORT_DIR = /^__[a-z0-9-]+__$/;
const posix = (p) => p.split("\\").join("/");

/** The product of every service folder: the owner placements first, then the product map, then the product folder it already sits in. */
export function placementOf(repo) {
  const read = (path) => {
    const file = join(repo, path);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  };
  const known = new Set(productKeys(read));
  const fromMap = productOfUnits(read);
  // an owner placement holds for the old folder and for the new one (a service that has moved stays where the owner put it)
  const owner = new Map();
  for (const m of OWNER_MOVES)
    if (m.from.startsWith("services/") && m.to.startsWith("services/"))
      for (const dir of [m.from, m.to]) owner.set(dir, m.to.split("/")[1]);
  const placed = new Map();
  const unplaced = [];
  for (const svc of listServices(repo)) {
    const domain = svc.dir.split("/")[1];
    const product =
      owner.get(svc.dir) ?? fromMap.get(svc.dir) ?? (known.has(domain) ? domain : null);
    if (product && known.has(product)) placed.set(svc.dir, product);
    else unplaced.push(svc.dir);
  }
  return { placed, unplaced };
}

/** The unit moves of a tree: `[{ from, to, product }]`, sorted; a service already in its product folder is not listed. */
export function planUnitMoves(repo) {
  const { placed, unplaced } = placementOf(repo);
  const moves = [];
  const taken = new Map();
  for (const [dir, product] of placed) {
    const name = dir.split("/").at(-1);
    const to = `services/${product}/${name}`;
    if (taken.has(to)) throw new Error(`two services meet at ${to}: ${taken.get(to)} and ${dir}`);
    taken.set(to, dir);
    if (to !== dir) moves.push({ from: dir, to, product });
  }
  if (existsSync(join(repo, SERVICE_KIT_FROM)))
    moves.push({ from: SERVICE_KIT_FROM, to: SERVICE_KIT_TO, product: "platform" });
  moves.sort((a, b) => a.from.localeCompare(b.from));
  return { moves, unplaced };
}

/** The kind folder a code file sits in (the nearest one above it), or null. */
function kindFolderOf(rel) {
  const dirs = rel.split("/").slice(0, -1);
  if (dirs.some((d) => SUPPORT_DIR.test(d))) return null;
  for (let i = dirs.length - 1; i >= 0; i--)
    if (Object.hasOwn(KIND_FOLDERS, dirs[i]))
      return { folder: dirs[i], kind: KIND_FOLDERS[dirs[i]], index: i };
  return null;
}

/**
 * The renames of one unit, `[[from, to]]` relative to it:
 * a code file in a kind folder takes the kind (`api.ts` in actions/ becomes `api.action.ts`; dots inside the stem become hyphens);
 * a file that already carries another kind sits in the folder of that kind (`x.function.ts` in services/ moves to functions/);
 * a test outside `__tests__/` moves into the `__tests__/` beside it.
 * @returns `{ moves, conflicts }`; a conflict is a target that is taken by a file that does not move away.
 */
export function planUnitRenames(unitDir, files = unitFiles(unitDir)) {
  const have = new Set(files);
  const wanted = new Map(); // from -> to
  for (const rel of files) {
    if (!CODE.test(rel) || rel.endsWith(".d.ts")) continue;
    const dirs = rel.split("/").slice(0, -1);
    const base = rel.slice(rel.lastIndexOf("/") + 1);
    const folder = rel.slice(0, rel.length - base.length);
    if (TEST.test(base)) {
      if (!dirs.some((d) => SUPPORT_DIR.test(d) || d === "fixtures"))
        wanted.set(rel, `${folder}__tests__/${base}`);
      continue;
    }
    if (/^index\.[cm]?[jt]sx?$/.test(base) || /\.generated\.[cm]?[jt]sx?$/.test(base)) continue;
    const at = kindFolderOf(rel);
    if (!at) continue;
    const ext = base.slice(base.lastIndexOf("."));
    const stem = base.slice(0, base.length - ext.length);
    if (stem.endsWith(`.${at.kind}`) && stem.length > at.kind.length + 1) continue;
    // another kind in the name: the file belongs in the folder of that kind
    const other = Object.entries(KIND_FOLDERS).find(
      ([, kind]) => kind !== at.kind && kind !== "config" && stem.endsWith(`.${kind}`),
    );
    if (other) {
      const parts = rel.split("/");
      parts[at.index] = other[0];
      wanted.set(rel, parts.join("/"));
      continue;
    }
    wanted.set(rel, `${folder}${stem.replaceAll(".", "-")}.${at.kind}${ext}`);
  }
  const conflicts = [];
  const targets = new Map();
  for (const [from, to] of wanted) {
    if (targets.has(to)) conflicts.push(`${from} and ${targets.get(to)} both become ${to}`);
    targets.set(to, from);
    if (have.has(to) && !wanted.has(to)) conflicts.push(`${from} becomes ${to}, which exists`);
  }
  const moves = [...wanted].sort((a, b) => a[0].localeCompare(b[0]));
  return { moves, conflicts };
}

/** The plan of a tree: unit moves, then the renames of every service (and of the shared kit) by the folder it will have. */
export function buildProductsPlan(repo) {
  const { moves: units, unplaced } = planUnitMoves(repo);
  const dirs = new Map(); // final folder -> folder it stands in now
  for (const svc of listServices(repo)) {
    const moved = units.find((u) => u.from === svc.dir);
    dirs.set(moved ? moved.to : svc.dir, svc.dir);
  }
  const kit = units.find((u) => u.from === SERVICE_KIT_FROM);
  if (kit) dirs.set(kit.to, kit.from);
  else if (existsSync(join(repo, SERVICE_KIT_TO))) dirs.set(SERVICE_KIT_TO, SERVICE_KIT_TO);
  const renames = [];
  const conflicts = [];
  for (const [unit, now] of [...dirs].sort((a, b) => a[0].localeCompare(b[0]))) {
    const { moves, conflicts: c } = planUnitRenames(join(repo, now));
    conflicts.push(...c.map((m) => `${unit}: ${m}`));
    if (moves.length) renames.push({ unit, moves });
  }
  const files = UNIT_FILE_MOVES.filter(
    (m) => existsSync(join(repo, m.from)) || existsSync(join(repo, m.to)),
  );
  return {
    area: "services-products",
    version: 1,
    summary: {
      units: units.length,
      files: files.length,
      renames: renames.reduce((n, r) => n + r.moves.length, 0),
      unplaced: unplaced.length,
      conflicts: conflicts.length,
    },
    units,
    files,
    renames,
    unplaced,
    conflicts,
  };
}

/** The fresh plan plus the moves of the committed plan that are already applied, so a partly applied tree keeps its record. */
export function mergeProductsPlan(repo, fresh, committed) {
  if (!committed) return fresh;
  const doneUnits = committed.units.filter(
    (u) => !existsSync(join(repo, u.from)) && existsSync(join(repo, u.to)),
  );
  const have = new Set(fresh.units.map((u) => u.from));
  const units = [...doneUnits.filter((u) => !have.has(u.from)), ...fresh.units].sort((a, b) =>
    a.from.localeCompare(b.from),
  );
  const byUnit = new Map(fresh.renames.map((r) => [r.unit, r.moves]));
  for (const r of committed.renames) {
    const done = r.moves.filter(
      ([from, to]) => !existsSync(join(repo, r.unit, from)) && existsSync(join(repo, r.unit, to)),
    );
    const cur = byUnit.get(r.unit) ?? [];
    const seen = new Set(cur.map(([from]) => from));
    byUnit.set(
      r.unit,
      [...done.filter(([from]) => !seen.has(from)), ...cur].sort((a, b) =>
        a[0].localeCompare(b[0]),
      ),
    );
  }
  const renames = [...byUnit]
    .filter(([, moves]) => moves.length)
    .map(([unit, moves]) => ({ unit, moves }))
    .sort((a, b) => a.unit.localeCompare(b.unit));
  return {
    ...fresh,
    summary: {
      ...fresh.summary,
      units: units.length,
      renames: renames.reduce((n, r) => n + r.moves.length, 0),
    },
    units,
    renames,
  };
}

/** Unit moves of the plan whose source is still on disk and whose target is not. */
export function pendingUnits(repo, plan) {
  return plan.units.filter((u) => existsSync(join(repo, u.from)) && !existsSync(join(repo, u.to)));
}

/** File moves of the plan (a config that takes its standard name) whose source is still on disk and whose target is not. */
export function pendingFiles(repo, plan) {
  return (plan.files ?? []).filter(
    (m) => existsSync(join(repo, m.from)) && !existsSync(join(repo, m.to)),
  );
}

/** Moves the files with git and rewrites every path string that names them; returns the files rewritten. */
export function moveUnitFiles(repo, moves, { docs = false } = {}) {
  for (const m of moves) execFileSync("git", ["mv", m.from, m.to], { cwd: repo });
  return moves.length ? rewriteServicePaths(repo, rowsOf(moves, []), { docs }) : [];
}

/** Renames of the plan whose source is still on disk and whose target is not (`{ unit, from, to }`). */
export function pendingRenames(repo, plan) {
  const out = [];
  for (const r of plan.renames)
    for (const [from, to] of r.moves)
      if (existsSync(join(repo, r.unit, from)) && !existsSync(join(repo, r.unit, to)))
        out.push({ unit: r.unit, from, to });
  return out;
}

const BINARY =
  /\.(?:png|jpe?g|gif|webp|avif|ico|icns|svgz?|pdf|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|zip|gz|tgz|glb|gltf|bin|wasm|lockb|keystore|jks|p12|der)$/i;
const CLI = "packages/academorix/cli";
/** Text that is never rewritten: the move registries and their fixtures, the installed skills, retired specs, the lockfile. */
const NO_REWRITE = [
  ".generated/structure/",
  `${CLI}/src/config/structure/`,
  `${CLI}/src/core/structure/`,
  `${CLI}/src/scripts/structure/`,
  `${CLI}/src/commands/structure/`,
  `${CLI}/__tests__/`,
  ".agents/skills/",
  ".agents/specs/",
  "pnpm-lock.yaml",
  "apps/e2e/src/__tests__/api/__fixtures__/",
];
/** The frozen records: legal texts and ADRs are never edited by a replay (the docs live in docs/ and, after the docs wave, in apps/academorix/docs/src/internal/). */
const FROZEN = [
  "apps/academorix/docs/src/internal/adr/",
  "apps/academorix/docs/src/internal/policies/legal/",
  "apps/academorix/docs/src/internal/adr/",
  "apps/academorix/docs/src/internal/policies/legal/",
];
const DOCS = ["docs/", "apps/academorix/docs/src/internal/"];

/** The tracked text files of the repository (a git listing, so nothing ignored is read). */
function trackedText(repo) {
  const listed = execFileSync("git", ["ls-files", "-z"], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return listed
    .split("\0")
    .filter((f) => f && !BINARY.test(f) && !isFrozenRecordPath(f) && existsSync(join(repo, f)));
}

const TOKEN =
  /(?<![\w@./-])((?:\.{1,2}\/)*)(services\/[A-Za-z0-9_.@()[\]-]+(?:\/[A-Za-z0-9_.@()[\]-]+)*)/g;

/** Where a path of the services is written without its `services/` (a key, a test list, a relative string): the files that name services that way. */
const BARE_SCOPE = [
  "services/",
  "packages/academorix/api/src/",
  "packages/figentra/audit/src/",
  `${CLI}/src/scripts/`,
  `${CLI}/src/core/`,
  `${CLI}/src/commands/`,
  ".generated/money-endpoints-baseline.json",
  ".generated/write-permissions.json",
];
const TEST_WEIGHTS = "services/scripts/test-weights.json";
/** Historical codemod data keeps the old paths on purpose. */
const BARE_SKIP = [`${CLI}/src/config/codemod/`];
const BARE =
  /(?<![\w@./-])((?:\.\.\/)*)([a-z][a-z0-9-]*\/[a-z][a-z0-9_-]*(?:\/[A-Za-z0-9_.@()[\]-]+)*)/g;
const RELATIVE_LIB =
  /(?<![\w@./-])((?:\.\.\/)+)lib\/([A-Za-z0-9_.@()[\]-]+(?:\/[A-Za-z0-9_.@()[\]-]+)*)/g;

/**
 * Rewrites every `services/...` path in the text files of the repository: an exact old file path becomes its new one (also without its extension),
 * and a path under a moved folder follows the folder. Docs are left alone unless `docs` is set, and frozen records never change.
 * Where a path is written without the leading `services/` (a service key, a test list, a path relative to services/), the files in BARE_SCOPE
 * follow it too, and a path `../../lib/...` that reaches the shared code from a service folder follows the lib to its new home.
 * @param rows - `{ files: Map(oldPath -> newPath), units: [{ from, to }] }`, repo-relative.
 * @param only - when set, the one list of repo-relative files to rewrite (the tests that read the real tree), bare paths included.
 * @returns the repo-relative files changed.
 */
export function rewriteServicePaths(
  repo,
  rows,
  { docs = false, dryRun = false, only = null } = {},
) {
  const units = [...rows.units].sort((a, b) => b.from.length - a.from.length);
  const swap = (token) => {
    const m = /^(.*?)([.,;:)]*)$/.exec(token);
    const bare = m[1];
    const tail = m[2];
    const hit = rows.files.get(bare) ?? rows.files.get(`${bare}.ts`)?.replace(/\.ts$/, "") ?? null;
    if (hit) return hit + tail;
    const tsx = rows.files.get(`${bare}.tsx`);
    if (tsx) return tsx.replace(/\.tsx$/, "") + tail;
    for (const u of units)
      if (bare === u.from || bare.startsWith(`${u.from}/`)) {
        const next = u.to + bare.slice(u.from.length);
        return (rows.files.get(next) ?? next) + tail;
      }
    return null;
  };
  const kit = rows.units.find((u) => u.from === SERVICE_KIT_FROM);
  const changed = [];
  const listed = only ? only.filter((f) => existsSync(join(repo, f))) : trackedText(repo);
  for (const f of listed) {
    if (!only && (NO_REWRITE.some((p) => f.startsWith(p)) || FROZEN.some((p) => f.startsWith(p))))
      continue;
    if (!only && !docs && DOCS.some((p) => f.startsWith(p))) continue;
    const file = join(repo, f);
    let before;
    try {
      if (statSync(file).size > 2_000_000) continue;
      before = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    let next = before;
    if (next.includes("services/"))
      next = next.replace(TOKEN, (all, up, path) => {
        const to = swap(path);
        return to === null ? all : up + to;
      });
    if (
      only ||
      (BARE_SCOPE.some((p) => f.startsWith(p)) && !BARE_SKIP.some((p) => f.startsWith(p)))
    ) {
      next = next.replace(BARE, (all, up, path) => {
        // `lib/...` is a word in too many places: only the weights file names a test as `lib/<file>`, the rest is the relative-lib pass below
        if (path.startsWith("lib/") && !(f === TEST_WEIGHTS && up === "")) return all;
        const to = swap(`services/${path}`);
        return to === null ? all : up + to.slice("services/".length);
      });
      if (
        kit &&
        f.startsWith("services/") &&
        !f.startsWith(`${kit.from}/`) &&
        !f.startsWith(`${kit.to}/`)
      ) {
        const depth = f.split("/").length - 2; // folders between services/ and the file
        const to = kit.to.slice("services/".length);
        next = next.replace(RELATIVE_LIB, (all, ups, rest) =>
          ups.length / 3 === depth ? `${ups}${to}/${rest}` : all,
        );
      }
    }
    if (next !== before) {
      changed.push(f);
      if (!dryRun) writeFileSync(file, next);
    }
  }
  return changed;
}

/** `{ files, units }` of a set of rows `[{ from, to }]` (repo-relative file moves) and unit moves. */
export function rowsOf(fileRows, units = []) {
  return { files: new Map(fileRows.map((r) => [r.from, r.to])), units };
}

/**
 * Runs one batch of file moves through the move engine: git mv, every specifier rewritten, folder readers followed, then the path strings.
 * @param moves - `[{ from, to }]` repo-relative paths under services/.
 * @param units - the unit moves the batch belongs to (their folders are followed in path strings).
 */
export function moveBatch(repo, moves, units = [], { docs = false } = {}) {
  const servicesDir = join(repo, "services");
  const rel = (p) => p.slice("services/".length);
  const moved = new Set(moves.map((m) => rel(m.from)));
  const keep = unitFiles(servicesDir).filter((f) => !moved.has(f));
  const plan = planMove({
    repo,
    unit: "services",
    map: { moves: moves.map((m) => ({ from: rel(m.from), to: rel(m.to) })), keep },
    scan: ["services", "apps", "packages", "workers", "infra", "tools", "ci", "tests"],
    protectedPaths: [],
    headers: false,
  });
  if (plan.blocked.length)
    throw new Error(`blocked references:\n${JSON.stringify(plan.blocked, null, 2)}`);
  const movesAbs = new Map(plan.moves.map((m) => [m.from, m.to]));
  const allOld = new Set(unitFiles(servicesDir).map((f) => join(servicesDir, f)));
  const byFile = new Map(plan.edits.map((e) => [e.file, e]));
  for (const file of plan.folderReaders.map((r) => join(repo, r))) {
    const found = readerEdits(file, readFileSync(file, "utf8"), movesAbs, allOld);
    if (!found.length) continue;
    const entry = byFile.get(file);
    if (entry) entry.changes.push(...found);
    else {
      const e = { file, changes: found };
      plan.edits.push(e);
      byFile.set(file, e);
    }
  }
  applyPlan(plan, { repo, git: true });
  applyStringPaths(plan.stringPaths, movesAbs);
  pruneEmpty(repo, moves);
  const strings = rewriteServicePaths(repo, rowsOf(moves, units), { docs });
  const touched = new Set(plan.edits.map((e) => movesAbs.get(e.file) ?? e.file));
  const broken = verifyResolves(
    repo,
    [...touched].filter((f) => existsSync(f)),
  );
  const unformatted = formatFiles(repo, [
    ...[...touched].map((f) => posix(f.startsWith(repo) ? f.slice(repo.length + 1) : f)),
    ...strings,
  ]);
  return {
    moved: plan.moves.length,
    specifiers: plan.summary.specifiersRewritten,
    strings,
    broken,
    unformatted,
    unresolved: plan.unresolved,
    folderReaders: plan.folderReaders,
  };
}

const FORMATTED = /\.(?:[cm]?[jt]sx?|json|jsonc|md|mdx|ya?ml|css)$/;

/**
 * Runs the workspace formatter over files a move rewrote (a longer path can push a line over the print width). Returns how many files it
 * could not format: all of them when the repository has no workspace oxfmt, so a person runs it before committing.
 */
export function formatFiles(repo, files) {
  const list = [...new Set(files)].filter((f) => FORMATTED.test(f) && existsSync(join(repo, f)));
  const bin = join(repo, "node_modules/.bin/oxfmt");
  if (!list.length) return 0;
  if (!existsSync(bin) || !existsSync(join(repo, ".oxfmtrc.jsonc"))) return list.length;
  let failed = 0;
  for (let i = 0; i < list.length; i += 150) {
    try {
      execFileSync(
        bin,
        ["-c", ".oxfmtrc.jsonc", "--no-error-on-unmatched-pattern", ...list.slice(i, i + 150)],
        {
          cwd: repo,
          stdio: "pipe",
        },
      );
    } catch {
      failed += Math.min(150, list.length - i);
    }
  }
  return failed;
}

/** Rewrites every stale reference in the files under `under` to where its path is now (see `repairStaleReferences`); returns the files changed. */
export function repairStale(repo, { under = ["services/"], dryRun = false } = {}) {
  const listed = execFileSync("git", ["ls-files", "-z"], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const files = listed
    .split("\0")
    .filter((f) => f && !isFrozenRecordPath(f) && existsSync(join(repo, f)));
  const read = (path) => {
    const file = join(repo, path);
    return existsSync(file) && statSync(file).isFile() ? readFileSync(file, "utf8") : undefined;
  };
  const fixed = repairStaleReferences({ files, read, productOf: productOfUnits(read), under });
  if (!dryRun) for (const f of fixed) writeFileSync(join(repo, f.path), f.text);
  return fixed.map((f) => f.path);
}

/**
 * The tests of the CLI that read the real tree and name its service files (a changed file, a baseline row, an expected path). They sit in
 * NO_REWRITE because other tests hold deliberate old-path fixtures, so the ones listed here follow the moves on purpose.
 */
export const FOLLOW_TESTS = [
  "packages/academorix/cli/__tests__/api/org-guard-facts.test.mjs",
  "packages/academorix/cli/__tests__/check/cast-baseline.test.mjs",
  "packages/academorix/cli/__tests__/check/check-links.test.mjs",
  "packages/academorix/cli/__tests__/check/check-migration-numbers.test.mjs",
  "packages/academorix/cli/__tests__/check/guard-queries.test.mjs",
  "packages/academorix/cli/__tests__/check/module-gates.test.mjs",
  "packages/academorix/cli/__tests__/ci/box-green-split.test.mjs",
  "packages/academorix/cli/__tests__/ci/one-time-links-inventory.test.mjs",
  "packages/academorix/cli/__tests__/gen/addon-facts.test.mjs",
  "packages/academorix/cli/__tests__/gen/addon-manifest.test.mjs",
  "packages/academorix/cli/__tests__/gen/field-classes.test.mjs",
  "packages/academorix/cli/__tests__/gen/gen-layout.test.mjs",
  "packages/academorix/cli/__tests__/gen/gen-service.test.mjs",
  "packages/academorix/cli/__tests__/gen/measure.test.mjs",
  "packages/academorix/cli/__tests__/secrets/manifest.test.mjs",
];

/** The file moves of a plan as rows `{ from, to }` over the final unit folders (a rename is recorded inside the unit it ends in). */
export function planFileRows(plan) {
  return plan.renames.flatMap((r) =>
    r.moves.map(([from, to]) => ({ from: `${r.unit}/${from}`, to: `${r.unit}/${to}` })),
  );
}

/** Makes the listed tests follow every move of the plan (units, renames, the config); returns the files changed. */
export function followTests(repo, plan, { files = FOLLOW_TESTS, dryRun = false } = {}) {
  const rows = rowsOf([...planFileRows(plan), ...(plan.files ?? [])], plan.units);
  return rewriteServicePaths(repo, rows, { only: files, dryRun });
}

/** The three places the shared code is named by a folder that no path string covers: the compiler alias and the test runner alias. */
export const UNIT_FIXUPS = [
  {
    file: "services/tsconfig.json",
    from: '"#lib/*": ["./lib/*"]',
    to: '"#lib/*": ["./platform/service-kit/*"]',
  },
  {
    file: "services/vitest.config.ts",
    from: '"#lib": path.resolve(import.meta.dirname, "./lib")',
    to: '"#lib": path.resolve(import.meta.dirname, "./platform/service-kit")',
  },
];

/** Applies the fixups: a text that holds `to` already is done, a text that holds neither is an error (the fixup no longer fits). */
export function applyFixups(repo, fixups = UNIT_FIXUPS) {
  const changed = [];
  for (const f of fixups) {
    const file = join(repo, f.file);
    const text = readFileSync(file, "utf8");
    if (text.includes(f.to)) continue;
    if (!text.includes(f.from)) throw new Error(`fixup no longer fits ${f.file}: ${f.from}`);
    writeFileSync(file, text.replace(f.from, f.to));
    changed.push(f.file);
  }
  return changed;
}

/** The test weights are keyed by path and written sorted (`test-weights.mjs` does the same): a moved key keeps its place in the order. */
export function sortTestWeights(repo) {
  const file = join(repo, TEST_WEIGHTS);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  const doc = JSON.parse(text);
  doc.files = Object.fromEntries(
    Object.entries(doc.files ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const next = `${JSON.stringify(doc, null, 2)}\n`;
  if (next === text) return false;
  writeFileSync(file, next);
  return true;
}

const PLACEMENT = `${CLI}/src/config/structure/product-units.json`;
export const PLACEMENT_STATUS = "owner accepted 29 Nov";

/**
 * The placement table follows the moves: unit ids (keys and values) are the new folders, a moved unit holds its product, the status says
 * the owner accepted the placement, and `folders` records every unit's old folder and its new one.
 * @returns whether the file changed.
 */
export function rewritePlacement(repo, units) {
  const file = join(repo, PLACEMENT);
  const before = readFileSync(file, "utf8");
  const doc = JSON.parse(before);
  const byFrom = new Map(units.map((u) => [u.from, u]));
  const swapText = (text) =>
    text.replace(TOKEN, (all, up, path) => {
      const bare = path.replace(/[.,;:)]+$/, "");
      const u = byFrom.get(bare);
      return u ? up + u.to + path.slice(bare.length) : all;
    });
  const walk = (v) => {
    if (typeof v === "string") return swapText(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [byFrom.get(k)?.to ?? k, walk(x)]),
      );
    return v;
  };
  const { folders = {}, ...rest } = doc;
  const next = walk(rest);
  next.status = PLACEMENT_STATUS;
  for (const u of units) {
    if (u.to === SERVICE_KIT_TO) continue;
    next.units[u.to] = { ...next.units[u.to], product: u.product };
  }
  // the record of old folders and new ones is data, never followed by a move
  next.folders = { ...folders, ...Object.fromEntries(units.map((u) => [u.from, u.to])) };
  const text = `${JSON.stringify(next, null, 2)}\n`;
  if (text === before) return false;
  writeFileSync(file, text);
  formatFiles(repo, [PLACEMENT]);
  return readFileSync(file, "utf8") !== before;
}

/** Every file of the unit moves still pending, as `[{ from, to }]`. */
export function unitFileRows(repo, plan) {
  const rows = [];
  for (const u of pendingUnits(repo, plan))
    for (const f of unitFiles(join(repo, u.from)))
      rows.push({ from: `${u.from}/${f}`, to: `${u.to}/${f}` });
  return rows;
}

/** Applies the committed plan. `phase` is units | renames | stale | all; each phase is idempotent. */
export function applyProductsPlan(repo, plan, { phase = "all", docs = false } = {}) {
  if (plan.unplaced?.length)
    throw new Error(`services without a product: ${plan.unplaced.join(", ")}`);
  if (plan.conflicts?.length) throw new Error(`rename conflicts:\n${plan.conflicts.join("\n")}`);
  const out = {};
  if (phase === "units" || phase === "all") {
    const rows = unitFileRows(repo, plan);
    out.units = rows.length ? moveBatch(repo, rows, pendingUnits(repo, plan), { docs }) : null;
    const fileMoves = pendingFiles(repo, plan);
    if (fileMoves.length) out.files = moveUnitFiles(repo, fileMoves, { docs });
    if (plan.units.length) {
      const fixed = [...applyFixups(repo)];
      if (rewritePlacement(repo, plan.units)) fixed.push(PLACEMENT);
      if (sortTestWeights(repo)) fixed.push(TEST_WEIGHTS);
      formatFiles(repo, fixed);
      out.wiring = fixed;
    }
  }
  if (phase === "renames" || phase === "all") {
    const rows = pendingRenames(repo, plan).map((r) => ({
      from: `${r.unit}/${r.from}`,
      to: `${r.unit}/${r.to}`,
    }));
    out.renames = rows.length ? moveBatch(repo, rows, [], { docs }) : null;
  }
  if (phase === "reads" || phase === "all") out.reads = repairRelativeReads(repo, plan);
  if (phase === "tests" || phase === "all") out.tests = followTests(repo, plan);
  if (phase === "stale" || phase === "all") out.stale = repairStale(repo);
  return out;
}

/** What is still to apply, counted (for --check). */
export function pendingCount(repo, plan) {
  return (
    pendingUnits(repo, plan).length +
    pendingFiles(repo, plan).length +
    pendingRenames(repo, plan).length +
    repairRelativeReads(repo, plan, { dryRun: true }).length +
    followTests(repo, plan, { dryRun: true }).length +
    repairStale(repo, { dryRun: true }).length
  );
}

/** What a move leaves behind: tracked files still under the old `services/lib` (a service folder that emptied holds nothing git tracks). */
export function leftovers(repo) {
  const listed = execFileSync("git", ["ls-files", "-z", "--", SERVICE_KIT_FROM], {
    cwd: repo,
    encoding: "utf8",
  });
  return listed ? [SERVICE_KIT_FROM] : [];
}

/** Removes the folders a batch emptied (git tracks files, so an empty folder is only noise on disk). */
export function pruneEmpty(repo, moves) {
  const dirs = new Set();
  for (const m of moves) {
    const d = posix(m.from);
    for (let cut = d.lastIndexOf("/"); cut > "services".length; cut = d.lastIndexOf("/", cut - 1))
      dirs.add(d.slice(0, cut));
  }
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
    const abs = join(repo, d);
    try {
      if (existsSync(abs) && readdirSync(abs).length === 0) rmdirSync(abs);
    } catch {
      // not empty or already gone: nothing to prune
    }
  }
}
