// Academorix file contract:
// Purpose: builds the reviewable map of the packages products pass (ACA-2841, Window B): which package moves to which product folder, which file goes where under src/{config,contracts,core,testing} and assets/, which file gets its kind suffix or its kind folder, which loose test goes into __tests__/, and which unit files a package still misses.
// Boundary: reads the git index and the working tree only; deterministic (sorted); never writes (the command does). Rules, not a list: a file added by another branch is placed by the same rules when the plan is re-run on a merged tree.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands), apps/academorix/docs/src/internal/standards/repo-layout.md (sections 2, 5, 7 and 11)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { testTarget } from "./packages-plan.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** The CLI package folder, found by its package.json so the tool keeps working when its own files move deeper. */
function cliRoot(from) {
  let dir = from;
  for (;;) {
    const file = join(dir, "package.json");
    if (existsSync(file) && JSON.parse(readFileSync(file, "utf8")).name === "@academorix/cli")
      return dir;
    const up = dirname(dir);
    if (up === dir) throw new Error("packages-products: the CLI package folder was not found");
    dir = up;
  }
}

export const PRODUCTS_CONFIG_FILE = join(
  cliRoot(here),
  "src/config/structure/packages-products.json",
);

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const TEST = /\.(?:test|spec)\.[cm]?[tj]sx?$/;
const GENERATED = /\.generated\.[cm]?[tj]sx?$/;

export function loadProductsConfig(file = PRODUCTS_CONFIG_FILE) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** `FooBar_baz` -> `foo-bar-baz`: the kebab-case spelling of a name; leading and trailing separators go. */
export function kebabOf(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .toLowerCase()
    .replace(/^-+/, "")
    .replace(/-+(\.|$)/g, "$1");
}

/** Whether a file name is a lowercase kebab-case name with dotted kind and extension parts. */
const FILE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:@[0-9]x)?(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const ALLOWED_CASE = new Set([
  "README.md",
  "AGENTS.md",
  "CHANGELOG.md",
  "TRANSLATIONS.md",
  "SPEC.md",
  "CLAUDE.md",
  "LICENSE",
  "NOTICE",
]);

/** Every tracked path of a checkout. */
export function trackedFiles(repoRoot) {
  return execFileSync("git", ["-C", repoRoot, "ls-files", "-z"], { maxBuffer: 1 << 28 })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
}

/** The packages (`packages/<scope>/<name>` with a package.json) of a list of tracked files, sorted. */
export function packageRoots(files, cfg) {
  const out = new Set();
  for (const f of files) {
    const parts = f.split("/");
    if (parts[0] === "packages" && parts.length === 4 && parts[3] === "package.json")
      out.add(parts.slice(0, 3).join("/"));
  }
  return [...out].filter((p) => !cfg.skipPackages.includes(p)).sort();
}

const isRootAllowedFile = (cfg, name) =>
  cfg.docFiles.includes(name) ||
  cfg.rootFiles.includes(name) ||
  cfg.rootPatterns.some((p) => new RegExp(p).test(name));

const kindOfFolder = (cfg, folder) => cfg.kindFolders[folder];
const folderOfKind = (cfg, kind) =>
  Object.entries(cfg.kindFolders).find(([, k]) => k === kind)?.[0];

/** The new package-relative path of a file by the layout rules alone (src entries into core/, strays at the root into src/ or assets/), or the same path. */
export function layoutPath(cfg, pkgRel, rel) {
  const override = cfg.overrides?.[pkgRel]?.[rel];
  if (override) return override;
  const parts = rel.split("/");
  if (parts[0] === "src") {
    const rest = parts.slice(1);
    if (rest.length === 1) {
      if (cfg.srcEntry.some((p) => new RegExp(p).test(rest[0]))) return rel;
      return `src/core/${rest[0]}`;
    }
    if (cfg.srcKeep.includes(rest[0])) return rel;
    return `src/core/${rest.join("/")}`;
  }
  const top = parts[0];
  if (parts.length === 1) {
    if (isRootAllowedFile(cfg, top)) return rel;
    if (/\.d\.[cm]?ts$/.test(top)) return `src/${top}`;
    if (CODE.test(top)) return `src/core/${top}`;
    if (top.endsWith(".css")) return `assets/css/${top}`;
    if (top.endsWith(".json")) return `src/config/${top}`;
    return `assets/docs/${top}`;
  }
  if (cfg.rootDirs.includes(top)) return rel;
  const rest = parts.slice(1);
  if (top === "test" || top === "tests") {
    const at = rest.indexOf("__tests__");
    if (at >= 0) return `__tests__/${rest.slice(at + 1).join("/")}`;
    return `src/testing/${rest.join("/")}`;
  }
  const to = cfg.rootDirMap[top] ?? `assets/${top}`;
  return `${to}/${rest.join("/")}`;
}

/** The kind of a `<name>.<kind>.<ext>` file name, when the kind is one the kind folders know. */
function kindOfName(cfg, base) {
  const m = /\.([a-z]+)\.[cm]?[tj]sx?$/.exec(base);
  if (!m) return undefined;
  return folderOfKind(cfg, m[1]) ? m[1] : undefined;
}

/**
 * The last adjustments of a package-relative path: a kebab-case name, a kind suffix in a kind folder, a kind folder for a file that names its kind.
 * Applies to files under src/ (and the names of any file).
 */
export function namePath(cfg, rel) {
  const parts = rel.split("/");
  let base = parts.at(-1);
  const dirs = parts.slice(0, -1);
  // names a tool or a standard owns keep their spelling: generated output, licence texts, BCP-47 locale files
  const keeps =
    dirs.includes("generated") ||
    dirs.includes("LICENSES") ||
    (dirs.some((d) => ["locales", "lang", "languages"].includes(d)) &&
      /^[a-z]{2,3}(?:-[A-Z][A-Za-z]{1,3})?(?:\.schema)?\.json$/.test(base));
  if (
    !keeps &&
    !ALLOWED_CASE.has(base) &&
    !FILE_NAME.test(base) &&
    !/^\.|^\d+_.*\.(?:up|down)\.sql$/.test(base)
  )
    base = kebabOf(base);
  const inSrc = dirs[0] === "src" && !dirs.includes("__tests__");
  const isCode =
    CODE.test(base) && !TEST.test(base) && !GENERATED.test(base) && !/\.d\.[cm]?ts$/.test(base);
  if (inSrc && isCode && !/^index\.[cm]?[tj]sx?$/.test(base)) {
    // nearest kind folder above the file
    let kind;
    for (let i = dirs.length - 1; i >= 0 && !kind; i--) {
      const k = kindOfFolder(cfg, dirs[i]);
      if (k) kind = { folder: dirs[i], kind: k };
    }
    if (kind) {
      const stem = base.replace(CODE, "");
      const ext = base.slice(stem.length);
      if (!(stem.endsWith(`.${kind.kind}`) && stem.length > kind.kind.length + 1)) {
        // a file that names another kind belongs to that kind's folder, which is handled below; else it gets the suffix
        if (!kindOfName(cfg, base) || cfg.kindSuffixAlways) base = `${stem}.${kind.kind}${ext}`;
      }
    }
    // a file that names its kind sits in the folder of its kind
    const named = kindOfName(cfg, base);
    if (named && named !== "config") {
      const folder = folderOfKind(cfg, named);
      if (folder && !dirs.slice(1).includes(folder)) dirs.push(folder);
    }
  }
  return [...dirs, base].join("/");
}

/** Maps every old file of a package to its new package-relative path; tests that are loose go beside their subject. */
export function planPackageMoves(repoRoot, cfg, pkgRel, files) {
  const prefix = `${pkgRel}/`;
  const own = files.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
  const moves = new Map();
  for (const rel of own) {
    let laid = layoutPath(cfg, pkgRel, rel);
    for (const [from, to] of Object.entries(cfg.dirRenames?.[pkgRel] ?? {}))
      if (laid.startsWith(`${from}/`)) laid = `${to}${laid.slice(from.length)}`;
    const named = cfg.overrides?.[pkgRel]?.[rel] ? laid : namePath(cfg, laid);
    if (named !== rel) moves.set(rel, named);
  }
  // loose tests (outside any __tests__ folder, under src) go into __tests__/ beside their subject
  const srcOwn = own.filter((f) => f.startsWith("src/"));
  const toSrc = (p) => p.slice("src/".length);
  const srcMoves = new Map();
  for (const [from, to] of moves)
    if (from.startsWith("src/") && to.startsWith("src/")) srcMoves.set(toSrc(from), toSrc(to));
  const taken = new Set(own.map((f) => moves.get(f) ?? f));
  for (const rel of srcOwn) {
    if (!TEST.test(rel) || rel.split("/").includes("__tests__")) continue;
    const dest = moves.get(rel) ?? rel;
    const rest = toSrc(rel);
    let to;
    try {
      to = testTarget({
        repoRoot,
        srcRel: `${pkgRel}/src`,
        file: rest,
        newPath: (p) => srcMoves.get(p) ?? p,
      });
    } catch {
      to = undefined;
    }
    const target = to ? `src/${to}` : `${posix.dirname(dest)}/__tests__/${posix.basename(dest)}`;
    if (target === dest || taken.has(target)) continue;
    taken.delete(dest);
    taken.add(target);
    moves.set(rel, target);
  }
  // a snapshot folder follows its test
  for (const rel of own) {
    const m = /^(.*)\/__snapshots__\/([^/]+)\.snap$/.exec(rel);
    if (!m) continue;
    const testFile = `${m[1]}/${m[2]}`;
    const testTo = moves.get(testFile);
    if (!testTo || moves.has(rel)) continue;
    moves.set(rel, `${posix.dirname(testTo)}/__snapshots__/${m[2]}.snap`);
  }
  return moves;
}

/** The home of a package: its product folder, or the same path. */
export const homeOf = (cfg, pkgRel) => cfg.homes[pkgRel] ?? pkgRel;

/** The unit files a package misses (changelog, licence, readme, tsconfig, vitest config), as `{ path, kind }` relative to the package. */
export function missingUnitFiles(cfg, pkgRel, own, moves) {
  const final = new Set(own.map((f) => moves.get(f) ?? f));
  const adds = [];
  for (const kind of cfg.unitFiles) {
    const name = kind.file;
    if (final.has(name)) continue;
    if (kind.only && !kind.only.includes(pkgRel)) continue;
    adds.push({ path: name, kind: kind.kind });
  }
  return adds;
}

/** The whole plan. */
export function buildProductsPlan(repoRoot, cfg = loadProductsConfig()) {
  const files = trackedFiles(repoRoot);
  const packages = {};
  const collisions = [];
  for (const pkgRel of packageRoots(files, cfg)) {
    const own = files
      .filter((f) => f.startsWith(`${pkgRel}/`))
      .map((f) => f.slice(pkgRel.length + 1));
    const moves = planPackageMoves(repoRoot, cfg, pkgRel, files);
    const home = homeOf(cfg, pkgRel);
    // two files may not land on the same path, nor on a path another file keeps
    const seen = new Map();
    for (const rel of own) {
      const to = moves.get(rel) ?? rel;
      if (seen.has(to)) collisions.push(`${pkgRel}/${to}: ${seen.get(to)} and ${rel}`);
      seen.set(to, rel);
    }
    const list = [...moves]
      .map(([from, to]) => ({
        from: `${pkgRel}/${from}`,
        to: `${home}/${to}`,
        kind: reasonOf(from, to),
      }))
      .sort((a, b) => a.from.localeCompare(b.from));
    // a package that only changes home moves every file as one folder; list them all so --check can tell what is pending
    if (home !== pkgRel)
      for (const rel of own)
        if (!moves.has(rel))
          list.push({ from: `${pkgRel}/${rel}`, to: `${home}/${rel}`, kind: "home" });
    list.sort((a, b) => a.from.localeCompare(b.from));
    const adds = missingUnitFiles(cfg, pkgRel, own, moves).map((a) => ({
      ...a,
      path: `${home}/${a.path}`,
    }));
    if (!list.length && !adds.length) continue;
    packages[pkgRel] = { home, moves: list, adds };
  }
  const summary = summarize(packages);
  return {
    version: 1,
    note: "Plan for ACA-2841, the packages products pass: packages sit at packages/<product>/<package>, src holds only config/, contracts/, core/, testing/ and __tests__/, kind suffixes and kind folders follow the standard, loose tests sit in __tests__/. Every move is a git mv; imports, path literals, exports maps (public specifiers unchanged) and callers are rewritten by --apply. Re-run --plan on a merged tree: the rules place new files the same way.",
    summary,
    collisions: collisions.sort(),
    packages,
  };
}

function reasonOf(from, to) {
  const f = from.split("/");
  const t = to.split("/");
  if (f.at(-1) !== t.at(-1)) return "name";
  if (f[0] === "src" && t[0] === "src" && t[1] === "core" && f[1] !== "core") return "layout";
  if (
    f[0] !== "src" &&
    f[0] !== "assets" &&
    (t[0] === "src" || t[0] === "assets" || t[0] === "__tests__")
  )
    return "root";
  if (t.includes("__tests__") && !f.includes("__tests__")) return "test";
  return "layout";
}

export function summarize(packages) {
  const all = Object.values(packages);
  const moves = all.flatMap((p) => p.moves);
  const count = (k) => moves.filter((m) => m.kind === k).length;
  return {
    packages: all.length,
    homes: all.filter((p) => p.moves.some((m) => m.kind === "home")).length,
    moves: moves.length,
    layout: count("layout"),
    root: count("root"),
    names: count("name"),
    tests: count("test"),
    home: count("home"),
    adds: all.reduce((n, p) => n + p.adds.length, 0),
  };
}

/** Moves of a plan as one flat list. */
export const planMoves = (plan) => Object.values(plan.packages).flatMap((p) => p.moves);

/** The moves still to apply: the source exists and the target does not. */
export function pendingProductMoves(repoRoot, plan) {
  return planMoves(plan).filter(
    (m) => existsSync(join(repoRoot, m.from)) && !existsSync(join(repoRoot, m.to)),
  );
}

/** The unit files still to add. */
export function pendingAdds(repoRoot, plan) {
  return Object.values(plan.packages)
    .flatMap((p) => p.adds)
    .filter((a) => !existsSync(join(repoRoot, a.path)));
}

/** The plan restricted to one package (repo-relative path of its current folder). */
export function onlyPackage(plan, pkgRel) {
  const keep = plan.packages[pkgRel];
  return { ...plan, packages: keep ? { [pkgRel]: keep } : {} };
}

/**
 * How the tree stands against a committed plan: `none` (nothing applied), `partial`, `done`, or `drift` (a planned file is missing and not at its target, or both exist).
 * A plan with only unit files to add counts as `none` until a file is added.
 */
export function appliedState(repoRoot, plan) {
  let applied = 0;
  let pending = 0;
  for (const m of planMoves(plan)) {
    const from = existsSync(join(repoRoot, m.from));
    const to = existsSync(join(repoRoot, m.to));
    if (from && !to) pending += 1;
    else if (!from && to) applied += 1;
    else return "drift";
  }
  if (!applied) return "none";
  return pending ? "partial" : "done";
}

/** The committed plan (the record of what was applied) plus the work a fresh plan finds that the record does not know: moves by source path, unit files by path. */
export function mergePlans(committed, fresh) {
  const packages = { ...committed.packages };
  for (const [pkg, p] of Object.entries(fresh.packages)) {
    const have = packages[pkg] ?? { home: p.home, moves: [], adds: [] };
    const known = new Set(have.moves.map((m) => m.from));
    const addKnown = new Set(have.adds.map((a) => a.path));
    packages[pkg] = {
      home: have.home,
      moves: [...have.moves, ...p.moves.filter((m) => !known.has(m.from))].sort((a, b) =>
        a.from.localeCompare(b.from),
      ),
      adds: [...have.adds, ...p.adds.filter((a) => !addKnown.has(a.path))],
    };
  }
  const sorted = Object.fromEntries(Object.entries(packages).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { ...committed, packages: sorted, summary: summarize(sorted), collisions: [] };
}
