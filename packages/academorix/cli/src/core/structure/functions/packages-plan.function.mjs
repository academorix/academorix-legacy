// Academorix file contract:
// Purpose: builds the reviewable map of the packages layout move (ACA-2841): which flat file at a package's src root goes to which concern folder, which tests follow their subject into __tests__/, and which *-test-kit files go to testing/.
// Boundary: reads the working tree and the hand-kept concern map only; deterministic (sorted); never writes (the command does). A file named by the package exports map, a build entry, a generator or an ambient declaration stays where it is and is listed as pinned. Tests outside src (at a package root or in its test/ folder) go to a __tests__ folder beside them.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { relativeSpecifiers, resolveSpecifier } from "./move-engine.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const CONCERNS_FILE = join(here, "../../../config/structure/packages-concerns.json");

const TEST = /\.(?:test|spec)\.[cm]?[tj]sx?$/;
const TEST_KIT = /(?:^|[-.])test-kit\.[cm]?[tj]sx?$/;
const GENERATED = /\.generated\./;
const AMBIENT = /\.d\.[cm]?ts$/;
const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;

const toStem = (file) => file.replace(/\.[^.]+$/, "");

/** Strings of a JSON value, depth first. */
function jsonStrings(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) jsonStrings(v, out);
  return out;
}

export function loadConcerns(file = CONCERNS_FILE) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Every package that has a package.json and a src folder, as repo-relative posix paths, sorted. */
export function listPackages(repoRoot, concerns = loadConcerns()) {
  const out = [];
  const root = join(repoRoot, "packages");
  for (const family of readdirSync(root, { withFileTypes: true })) {
    if (!family.isDirectory() || family.name === "node_modules") continue;
    for (const pkg of readdirSync(join(root, family.name), { withFileTypes: true })) {
      if (!pkg.isDirectory()) continue;
      const rel = `packages/${family.name}/${pkg.name}`;
      if (concerns.skipPackages.includes(rel)) continue;
      if (existsSync(join(repoRoot, rel, "package.json")) && existsSync(join(repoRoot, rel, "src")))
        out.push(rel);
    }
  }
  return out.sort();
}

/** Every package that has a package.json (with or without a src folder), as repo-relative posix paths, sorted. */
export function listPackageDirs(repoRoot, concerns = loadConcerns()) {
  const out = [];
  const root = join(repoRoot, "packages");
  for (const family of readdirSync(root, { withFileTypes: true })) {
    if (!family.isDirectory() || family.name === "node_modules") continue;
    for (const pkg of readdirSync(join(root, family.name), { withFileTypes: true })) {
      if (!pkg.isDirectory()) continue;
      const rel = `packages/${family.name}/${pkg.name}`;
      if (concerns.skipPackages.includes(rel)) continue;
      if (existsSync(join(repoRoot, rel, "package.json"))) out.push(rel);
    }
  }
  return out.sort();
}

/** Folders outside src whose loose tests move into a __tests__ folder of their own: the package root and a test/ or tests/ folder. */
const PACKAGE_TEST_DIRS = ["", "test", "tests"];

/**
 * Tests outside src: a test file at a package root or directly in its test/ (tests/) folder goes to `__tests__/` beside it. Test helpers (fixtures, css rules) stay.
 * @returns `{ [pkgRel]: [{ from, to, kind: "test" }] }`, only for packages that have such a test still loose.
 */
export function packageLevelTestMoves(repoRoot, concerns = loadConcerns()) {
  const out = {};
  for (const pkgRel of listPackageDirs(repoRoot, concerns)) {
    const moves = [];
    for (const sub of PACKAGE_TEST_DIRS) {
      const dir = sub ? `${pkgRel}/${sub}` : pkgRel;
      const abs = join(repoRoot, dir);
      if (!existsSync(abs)) continue;
      for (const entry of readdirSync(abs, { withFileTypes: true })) {
        if (!entry.isFile() || !TEST.test(entry.name)) continue;
        const to = `${dir}/__tests__/${entry.name}`;
        if (existsSync(join(repoRoot, to))) continue;
        moves.push({ from: `${dir}/${entry.name}`, to, kind: "test" });
      }
    }
    if (moves.length) out[pkgRel] = moves.sort((a, b) => a.from.localeCompare(b.from));
  }
  return out;
}

/** The plan with the package-level test moves added (idempotent: a move already in the plan is not added twice; packages stay sorted). */
export function withPackageTests(plan, repoRoot, concerns = loadConcerns()) {
  const extra = packageLevelTestMoves(repoRoot, concerns);
  if (!Object.keys(extra).length) return plan;
  const packages = { ...plan.packages };
  for (const [pkgRel, moves] of Object.entries(extra)) {
    const have = packages[pkgRel] ?? { pinned: [], moves: [] };
    const known = new Set(have.moves.map((m) => m.from));
    const added = moves.filter((m) => !known.has(m.from));
    if (!added.length) continue;
    packages[pkgRel] = {
      ...have,
      moves: [...have.moves, ...added].sort((a, b) => a.from.localeCompare(b.from)),
    };
  }
  const sorted = Object.fromEntries(Object.entries(packages).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { ...plan, packages: sorted, summary: summarize(sorted, plan.undecided) };
}

/** Every file under a folder, relative to it (posix), without vendored or built folders. */
function walk(dir, skip = new Set(["node_modules", "dist", ".turbo", ".tsbuildinfo"])) {
  const out = [];
  const go = (d, prefix) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      if (entry.isDirectory()) go(join(d, entry.name), `${prefix}${entry.name}/`);
      else out.push(`${prefix}${entry.name}`);
    }
  };
  go(dir, "");
  return out.sort();
}

/** Flat files of src that stay put, with the reason. */
export function pinnedFiles(repoRoot, pkgRel, flat) {
  const pinned = new Map();
  const pin = (file, reason) => {
    if (flat.includes(file) && !pinned.has(file)) pinned.set(file, reason);
  };
  const pkgDir = join(repoRoot, pkgRel);
  const pj = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  for (const field of [pj.exports, pj.main, pj.module, pj.types, pj.bin, pj.browser]) {
    for (const s of jsonStrings(field)) {
      const m = /^\.\/src\/([^/]+)$/.exec(s);
      if (m) pin(m[1], "named in the exports map");
    }
  }
  for (const entry of readdirSync(pkgDir, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !/(?:\.config\.[cm]?[tj]s|tsconfig[^/]*\.json|turbo\.jsonc|\.jsonc?)$/.test(entry.name)
    )
      continue;
    if (entry.name === "package.json") continue;
    const text = readFileSync(join(pkgDir, entry.name), "utf8");
    for (const m of text.matchAll(/\bsrc\/([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)\b/g))
      pin(m[1], `named in ${entry.name}`);
  }
  for (const file of flat) {
    if (/^index\.[cm]?[tj]sx?$/.test(file)) pin(file, "package entry");
    else if (AMBIENT.test(file)) pin(file, "ambient declarations");
    else if (GENERATED.test(file)) pin(file, "generator output");
  }
  return pinned;
}

/** The concern folder of a flat source file, or undefined. */
export function concernFor(config, file) {
  if (TEST_KIT.test(file)) return config.testKit;
  const stem = toStem(file);
  for (const [pattern, folder] of config.rules ?? []) {
    if (new RegExp(pattern).test(stem)) return folder;
  }
  return config.default;
}

/**
 * Where a test goes: into the __tests__ folder beside its subject (the first source file it imports that is not a test helper), after the subject has moved.
 * A test that already sits in a __tests__ folder stays unless its subject moved; a test outside any __tests__ folder always goes into one.
 */
export function testTarget({ repoRoot, srcRel, file, newPath }) {
  const abs = join(repoRoot, srcRel, file);
  const inTests = file.split("/").includes("__tests__");
  const text = readFileSync(abs, "utf8");
  const candidates = [];
  for (const s of relativeSpecifiers(text)) {
    const dest = resolveSpecifier(abs, s.spec);
    if (!dest) continue;
    const rel = posix.relative(
      join(repoRoot, srcRel).split("\\").join("/"),
      dest.split("\\").join("/"),
    );
    if (rel.startsWith("..") || rel.split("/").includes("__tests__") || TEST.test(rel)) continue;
    if (TEST_KIT.test(rel) || rel.startsWith("testing/")) continue;
    if (!candidates.includes(rel)) candidates.push(rel);
  }
  // the subject is the file the test is named after; else the first source file it imports
  const testStem = toStem(basename(file)).replace(/\.(?:test|spec)$/, "");
  const stemOf = (rel) => toStem(basename(rel));
  const subject =
    candidates.find((c) => stemOf(c) === testStem) ??
    candidates.find((c) =>
      new RegExp(`^${stemOf(c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[.\\-_]`).test(testStem),
    ) ??
    candidates[0];
  const moved = subject ? newPath(subject) : undefined;
  const name = basename(file);
  if (inTests) {
    if (!moved || moved === subject) return undefined;
    return `${posix.dirname(moved)}/__tests__/${name}`.replace(/^\.\//, "");
  }
  const dir = moved ? posix.dirname(moved) : posix.dirname(file);
  return `${dir === "." ? "" : `${dir}/`}__tests__/${name}`;
}

/** Totals of a set of packages, in the plan's summary shape. */
export function summarize(packages, undecided = []) {
  const all = Object.values(packages);
  const moves = all.flatMap((p) => p.moves);
  const kind = (k) => moves.filter((m) => m.kind === k).length;
  return {
    packages: all.filter((p) => p.moves.length).length,
    moves: moves.length,
    source: kind("source"),
    tests: kind("test"),
    testKits: kind("test-kit"),
    pinned: all.reduce((n, p) => n + p.pinned.length, 0),
    undecided: undecided.length,
  };
}

/** The committed plan with one package taken from a fresh plan (a package re-planned on its own while the others are applied). */
export function replacePackage(committed, fresh, pkgRel) {
  const packages = { ...committed.packages };
  if (fresh.packages[pkgRel]) packages[pkgRel] = fresh.packages[pkgRel];
  else delete packages[pkgRel];
  const undecided = fresh.undecided.filter((f) => f.startsWith(`${pkgRel}/`));
  return { ...committed, packages, undecided, summary: summarize(packages, undecided) };
}

/** The whole plan. */
export function buildPackagesPlan(repoRoot, concerns = loadConcerns()) {
  const packages = {};
  const undecided = [];
  for (const pkgRel of listPackages(repoRoot, concerns)) {
    const srcRel = `${pkgRel}/src`;
    const srcDir = join(repoRoot, srcRel);
    const all = walk(srcDir);
    const flat = all.filter((f) => !f.includes("/"));
    const config = { ...concerns.packages[pkgRel], testKit: concerns.testKit };
    const pinned = pinnedFiles(repoRoot, pkgRel, flat);
    const moves = new Map();
    // 1. flat source files and test kits go to their concern folder
    for (const file of flat) {
      if (pinned.has(file) || TEST.test(file)) continue;
      const folder = concernFor(config, file);
      if (!folder) {
        undecided.push(`${srcRel}/${file}`);
        continue;
      }
      moves.set(file, {
        to: `${folder}/${file}`,
        kind: TEST_KIT.test(file) ? "test-kit" : "source",
      });
    }
    const newPath = (rel) => moves.get(rel)?.to ?? rel;
    // 2. tests follow their subject into __tests__; a test whose target is taken stays where it is
    const taken = new Set([...moves.values()].map((v) => v.to));
    for (const file of all) {
      if (!TEST.test(file)) continue;
      const to = testTarget({ repoRoot, srcRel, file, newPath });
      if (!to || to === file) continue;
      const exists = all.includes(to) && !moves.has(to);
      if (taken.has(to) || exists) continue;
      taken.add(to);
      moves.set(file, { to, kind: "test" });
    }
    const list = [...moves]
      .map(([from, v]) => ({ from: `${srcRel}/${from}`, to: `${srcRel}/${v.to}`, kind: v.kind }))
      .sort((a, b) => a.from.localeCompare(b.from));
    if (!list.length && !pinned.size) continue;
    packages[pkgRel] = {
      pinned: [...pinned]
        .map(([file, reason]) => ({ file: `${srcRel}/${file}`, reason }))
        .sort((a, b) => a.file.localeCompare(b.file)),
      moves: list,
    };
  }
  const plan = {
    version: 1,
    note: "Plan for ACA-2841, packages wave. Every move is a git mv; relative imports, re-exports, vi.mock paths and path strings are rewritten by --apply; public specifiers and every package exports map are unchanged (a file named by an exports map or build entry is pinned). The proof is an empty exports-map diff, every public specifier resolving, an unchanged API inventory and generated client, and green typechecks.",
    layout: {
      "src/index.ts":
        "the package entry stays at the root with every file an exports map or build entry names",
      "src/<concern>/<name>.ts":
        "a flat file moves into the folder its concern names (packages-concerns.json)",
      "src/<concern>/__tests__/<name>.test.ts": "a test sits beside its subject",
      "src/testing/<name>-test-kit.ts": "test kits",
      "<package or test>/__tests__/<name>.test.ts":
        "a test outside src (package root, test/ folder) goes into __tests__ beside it",
    },
    summary: summarize(packages, undecided),
    undecided: undecided.sort(),
    packages,
  };
  return withPackageTests(plan, repoRoot, concerns);
}

/** Moves of a plan as one flat list, repo-relative, with absolute paths for the engine. */
export function planMoves(plan) {
  return Object.values(plan.packages).flatMap((p) => p.moves);
}

/** The moves of a plan still to apply: the source exists and the target does not. */
export function pendingMoves(repoRoot, plan) {
  return planMoves(plan).filter(
    (m) => existsSync(resolve(repoRoot, m.from)) && !existsSync(resolve(repoRoot, m.to)),
  );
}

/**
 * How the tree stands against a committed plan: `none` (nothing applied yet), `partial`, `done`, or `drift` (a planned file is both missing and not at its target, or both present).
 */
export function appliedState(repoRoot, plan) {
  let applied = 0;
  let pending = 0;
  for (const m of planMoves(plan)) {
    const from = existsSync(resolve(repoRoot, m.from));
    const to = existsSync(resolve(repoRoot, m.to));
    if (from && !to) pending += 1;
    else if (!from && to) applied += 1;
    else return "drift";
  }
  if (!applied) return "none";
  return pending ? "partial" : "done";
}

/** The plan restricted to one package (repo-relative path). */
export function onlyPackage(plan, pkgRel) {
  const keep = plan.packages[pkgRel];
  return { ...plan, packages: keep ? { [pkgRel]: keep } : {} };
}

export { CODE };
