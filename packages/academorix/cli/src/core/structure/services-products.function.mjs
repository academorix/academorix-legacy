// Academorix file contract:
// Purpose: plans and applies the products pass of the services: every Encore service moves from services/<domain>/<service> to services/<product>/<service>, the shared services/lib becomes services/platform/service-kit, every code file in a kind folder takes its kind suffix (<name>.<kind>.ts), and every test sits in a __tests__/ folder.
// Boundary: whole-file moves through the shared move engine (git mv, every relative import, re-export, dynamic import and vi.mock rewritten, folder readers and path strings followed); the plan is data (units and per-service renames) that --apply replays and is idempotent; nothing but the files named in the plan moves, and a path that is already in place is skipped.
// Runtime: node
// Governing contract: docs/standards/repo-layout.md (sections 3, 7 and 11), packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KIND_FOLDERS, OWNER_MOVES } from "../../config/structure/layout-rules.config.mjs";
import { productKeys, productOfUnits } from "./layout-units.function.mjs";
import { applyPlan, planMove, unitFiles, verifyResolves } from "./move-engine.function.mjs";
import { readerEdits } from "./services-apply.function.mjs";
import { listServices } from "./services-plan.function.mjs";
import { repairStaleReferences } from "./stale-paths.function.mjs";

/** The shared code of the services: it is no service, so it sits in the platform product under a name that says what it is. */
export const SERVICE_KIT_FROM = "services/lib";
export const SERVICE_KIT_TO = "services/platform/service-kit";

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
  return {
    area: "services-products",
    version: 1,
    summary: {
      units: units.length,
      renames: renames.reduce((n, r) => n + r.moves.length, 0),
      unplaced: unplaced.length,
      conflicts: conflicts.length,
    },
    units,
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
  "apps/e2e/api/__fixtures__/",
];
/** The frozen records: legal texts and ADRs are never edited by a replay (the docs live in docs/ and, after the docs wave, in apps/docs/src/internal/). */
const FROZEN = [
  "docs/adr/",
  "docs/policies/legal/",
  "apps/docs/src/internal/adr/",
  "apps/docs/src/internal/policies/legal/",
];
const DOCS = ["docs/", "apps/docs/src/internal/"];

/** The tracked text files of the repository (a git listing, so nothing ignored is read). */
function trackedText(repo) {
  const listed = execFileSync("git", ["ls-files", "-z"], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return listed.split("\0").filter((f) => f && !BINARY.test(f) && existsSync(join(repo, f)));
}

const TOKEN =
  /(?<![\w@./-])((?:\.{1,2}\/)*)(services\/[A-Za-z0-9_.@()[\]-]+(?:\/[A-Za-z0-9_.@()[\]-]+)*)/g;

/**
 * Rewrites every `services/...` path in the text files of the repository: an exact old file path becomes its new one (also without its extension),
 * and a path under a moved folder follows the folder. Docs are left alone unless `docs` is set, and frozen records never change.
 * @param rows - `{ files: Map(oldPath -> newPath), units: [{ from, to }] }`, repo-relative.
 * @returns the repo-relative files changed.
 */
export function rewriteServicePaths(repo, rows, { docs = false, dryRun = false } = {}) {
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
  const changed = [];
  for (const f of trackedText(repo)) {
    if (NO_REWRITE.some((p) => f.startsWith(p)) || FROZEN.some((p) => f.startsWith(p))) continue;
    if (!docs && DOCS.some((p) => f.startsWith(p))) continue;
    const file = join(repo, f);
    let text;
    try {
      if (statSync(file).size > 2_000_000) continue;
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    if (!text.includes("services/")) continue;
    const next = text.replace(TOKEN, (all, up, path) => {
      const to = swap(path);
      return to === null ? all : up + to;
    });
    if (next !== text) {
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
  const files = listed.split("\0").filter((f) => f && existsSync(join(repo, f)));
  const read = (path) => {
    const file = join(repo, path);
    return existsSync(file) && statSync(file).isFile() ? readFileSync(file, "utf8") : undefined;
  };
  const fixed = repairStaleReferences({ files, read, productOf: productOfUnits(read), under });
  if (!dryRun) for (const f of fixed) writeFileSync(join(repo, f.path), f.text);
  return fixed.map((f) => f.path);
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
  }
  if (phase === "renames" || phase === "all") {
    const rows = pendingRenames(repo, plan).map((r) => ({
      from: `${r.unit}/${r.from}`,
      to: `${r.unit}/${r.to}`,
    }));
    out.renames = rows.length ? moveBatch(repo, rows, [], { docs }) : null;
  }
  if (phase === "stale" || phase === "all") out.stale = repairStale(repo);
  return out;
}

/** What is still to apply, counted (for --check). */
export function pendingCount(repo, plan) {
  return (
    pendingUnits(repo, plan).length +
    pendingRenames(repo, plan).length +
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
