#!/usr/bin/env node
// tailwind-variants guard for every HeroUI and Stackra user in the workspace (ACA-1995, ACA-2379).
//
//   node packages/academorix/cli/bin/academorix.mjs check tailwind-variants [--root <dir>]
//
// heroui-native (peer ^3.2.2) and @heroui-pro/react (peer >=3.3.1) pass a custom `twMergeConfig`
// to tailwind-variants when their modules load. tailwind-variants 4.x throws on that outside its
// `tailwind-variants/config` entry: iOS 1.1.0 died at launch and the console Assistant panel never
// opened (Pro's text-shimmer styles) once 70d0e4e22 moved the catalog to 4.0.2.
//
// For every workspace package that depends on one of LIBRARIES, this resolves the library from that
// package's own package.json, then tailwind-variants from the library's own location, the way Metro
// and Vite do (real paths, so a copy pnpm hoisted into node_modules/.pnpm/node_modules counts). It
// fails when
//   - the copy's version is outside the range the library declares (dependencies or
//     peerDependencies), or
//   - the copy is one the library shares with the app (a peer, or reached by hoisting) and tv()
//     throws after a custom defaultConfig.twMergeConfig is set, as heroui-native does at import.
// A copy the library pins as its own dependency is private to it; only its range is checked.
// The workspace package's own tailwind-variants (if it lists one) gets the tv() check too.
//
// The licensed packages in PEER_EXTENSIONS import tailwind-variants but their registry stubs (what
// pnpm resolves) declare no peer, so pnpm-workspace.yaml packageExtensions gives them one. The check
// fails when that extension is missing, and when such a package still reaches tailwind-variants
// through the hoist (node_modules/.pnpm/node_modules) instead of its own link.
//
// A bundler alias overrides all of that: apps/academorix/console/vite.config.ts (sharedTailwindVariants,
// ACA-1974) sends every tailwind-variants import to one copy, the console's own catalog copy since
// ACA-2378 (before, the copy next to @heroui/react), so HeroUI Pro loads that copy in the built
// console. The check probes the alias target against the ranges of the libraries that share it and
// lists the libraries whose own pin the alias overrides; an alias of another shape fails until the
// check is taught it.
//
// Exit 0 when every copy passes, 1 otherwise. Needs an installed workspace. Wired into `pnpm verify`
// and the CI "Repository checks" step (pnpm academorix check tailwind-variants).

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { parse as parseYaml } from "yaml";

/** Libraries whose tailwind-variants copy is checked. */
export const LIBRARIES = [
  "heroui-native",
  "heroui-native-pro",
  "@heroui/react",
  "@heroui/styles",
  "@heroui-pro/react",
  "@stackra/ui",
];

/**
 * Licensed packages that import tailwind-variants while their registry stub declares no peer (the
 * real payload, written by packages/academorix/cli/src/core/scripts/deploy/heroui-pro-install.script.mjs after pnpm resolved, is not what
 * pnpm sees). Each needs `packageExtensions.<name>.peerDependencies.tailwind-variants` in
 * pnpm-workspace.yaml so pnpm links the app's copy next to it instead of leaving it to the hoist.
 */
export const PEER_EXTENSIONS = ["@heroui-pro/react", "heroui-native-pro"];

/** The tailwind-variants peer ranges pnpm-workspace.yaml packageExtensions adds, by package name. */
export function extensionRanges(root) {
  const config = parseYaml(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")) ?? {};
  const out = {};
  for (const [selector, ext] of Object.entries(config.packageExtensions ?? {})) {
    const range = ext?.peerDependencies?.["tailwind-variants"];
    // A selector is a name, optionally with a version range ("@heroui-pro/react@1").
    if (range) out[selector.replace(/(.)@[^@/]*$/, "$1")] = range;
  }
  return out;
}

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

// ---------------------------------------------------------------------------------------------
// Semver ranges, enough for what package.json files declare: exact, ^, ~, x-ranges, comparators
// (>=, <=, >, <, =), space-joined AND sets, `||` and hyphen ranges. Prerelease tags are ignored.

const parseVersion = (v) => {
  const m = /^\s*v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?/.exec(v);
  if (!m) return null;
  const n = (s) => (s === undefined || /[xX*]/.test(s) ? null : Number(s));
  return [n(m[1]), n(m[2]), n(m[3])];
};

const cmp = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
};

/** One comparator set ("^3.2.2", ">=3.3.1 <5", "1.x") as a list of [op, version] tests. */
const comparators = (set) => {
  const out = [];
  const hyphen = /^\s*(\S+)\s+-\s+(\S+)\s*$/.exec(set);
  if (hyphen) return [...comparators(`>=${hyphen[1]}`), ...comparators(`<=${hyphen[2]}`)];
  for (const token of set.trim().split(/\s+/).filter(Boolean)) {
    const m = /^(\^|~|>=|<=|>|<|=)?(.*)$/.exec(token);
    const op = m[1] ?? "";
    const p = parseVersion(m[2]);
    if (!p || p[0] === null) {
      out.push([">=", [0, 0, 0]]);
      continue;
    }
    const [M, mi, pa] = p;
    const lo = [M, mi ?? 0, pa ?? 0];
    if (op === "^") {
      const hi =
        M > 0 || mi === null
          ? [M + 1, 0, 0]
          : mi > 0 || pa === null
            ? [0, mi + 1, 0]
            : [0, 0, pa + 1];
      out.push([">=", lo], ["<", hi]);
    } else if (op === "~") {
      out.push([">=", lo], ["<", mi === null ? [M + 1, 0, 0] : [M, mi + 1, 0]]);
    } else if (op === "" || op === "=") {
      if (mi === null) out.push([">=", lo], ["<", [M + 1, 0, 0]]);
      else if (pa === null) out.push([">=", lo], ["<", [M, mi + 1, 0]]);
      else out.push(["=", lo]);
    } else {
      out.push([op, lo]);
    }
  }
  return out;
};

/** True when `version` satisfies the npm `range`. */
export function satisfies(version, range) {
  const v = parseVersion(version);
  if (!v || v.includes(null)) return false;
  const test = ([op, b]) => {
    const c = cmp(v, b);
    return op === ">="
      ? c >= 0
      : op === "<="
        ? c <= 0
        : op === ">"
          ? c > 0
          : op === "<"
            ? c < 0
            : c === 0;
  };
  return range.split("||").some((set) => comparators(set).every(test));
}

// ---------------------------------------------------------------------------------------------

/** Workspace package folders from pnpm-workspace.yaml (`dir`, `dir/*` and `dir/**` globs). */
export function workspacePackages(root) {
  const text = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
  const globs = [];
  let inPackages = false;
  for (const line of text.split("\n")) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    const m = /^\s+-\s+["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line);
    if (m) globs.push(m[1]);
    else if (/^\S/.test(line)) break;
  }
  const dirs = [];
  for (const glob of globs) {
    if (glob.startsWith("!")) continue;
    const base = glob.replace(/\/\*+$/, "");
    if (base === glob) {
      if (existsSync(join(root, glob, "package.json"))) dirs.push(glob);
      continue;
    }
    let entries = [];
    try {
      entries = readdirSync(join(root, base), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries)
      if (e.isDirectory() && existsSync(join(root, base, e.name, "package.json")))
        dirs.push(`${base}/${e.name}`);
  }
  return dirs.sort();
}

/** The tailwind-variants range a package.json declares, and whether it is its own (pinned) copy. */
export function declaredRange(pkg) {
  const own =
    pkg.dependencies?.["tailwind-variants"] ?? pkg.optionalDependencies?.["tailwind-variants"];
  if (own) return { range: own, kind: "dependency" };
  const peer = pkg.peerDependencies?.["tailwind-variants"];
  if (peer) return { range: peer, kind: "peer" };
  return { range: null, kind: "none" };
}

const probeCache = new Map();

/**
 * Runs tv() on the tailwind-variants copy at `entry` after setting the merge config heroui-native's
 * helpers/external/utils/cn.js sets at import. Returns null when it works, else the error message.
 */
export async function probe(entry) {
  const real = realpathSync(entry);
  if (probeCache.has(real)) return probeCache.get(real);
  let result = null;
  try {
    const mod = await import(pathToFileURL(real).href);
    const tvModule = mod.tv ? mod : mod.default;
    const before = tvModule.defaultConfig.twMergeConfig;
    try {
      tvModule.defaultConfig.twMergeConfig = {
        ...before,
        classGroups: {
          opacity: [{ opacity: ["disabled"] }],
          "border-w": [{ border: ["field-width"] }],
        },
      };
      const button = tvModule.tv({
        base: "p-2 opacity-disabled",
        variants: { size: { sm: "p-1" } },
      });
      button({ size: "sm" });
      // Pro's text-shimmer passes its own config as tv()'s second argument.
      tvModule.tv({ base: "p-2" }, { twMergeConfig: { classGroups: {} } })();
    } finally {
      tvModule.defaultConfig.twMergeConfig = before;
    }
  } catch (error) {
    result = String(error?.message ?? error).split("\n")[0];
  }
  probeCache.set(real, result);
  return result;
}

const versionAt = (pkgJsonPath) => readJson(pkgJsonPath).version;

/** Resolves `name` (its package.json and main entry) from the folder holding `fromPkgJson`. */
function resolveFrom(fromPkgJson, name) {
  const req = createRequire(fromPkgJson);
  // The node_modules folders Node (and Metro / Vite) search from here, nearest first. Looked up
  // directly so a package whose "exports" hides ./package.json (@stackra/ui) is still found.
  const dir = (req.resolve.paths(name) ?? [])
    .map((base) => join(base, name))
    .find((candidate) => existsSync(join(candidate, "package.json")));
  if (!dir) return null;
  let entry = null;
  try {
    entry = req.resolve(name);
  } catch {
    entry = null;
  }
  // pnpm's hoist folder: what a package reaches when nothing is linked next to it.
  const hoisted = /[\\/]node_modules[\\/]\.pnpm[\\/]node_modules[\\/]/.test(dir);
  return { pkgJson: realpathSync(join(dir, "package.json")), entry, hoisted };
}

const VITE_CONFIGS = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];

/**
 * A Vite config that aliases tailwind-variants decides the copy every library in the bundle gets.
 * The known shape (apps/academorix/console, ACA-1974) points it at the copy next to @heroui/react.
 */
export async function checkViteAlias(root, dir, shared, rows, problems, pinned = []) {
  const file = VITE_CONFIGS.map((f) => join(root, dir, f)).find((f) => existsSync(f));
  if (!file) return;
  const text = readFileSync(file, "utf8");
  if (!/["']tailwind-variants["']\s*:/.test(text)) return;
  const name = relative(root, file);
  // The two shapes sharedTailwindVariants has had: the app's own copy, or the copy next to @heroui/react.
  const own = /new URL\(\s*["']\.\/node_modules\/tailwind-variants["']/.test(text);
  const nextToKit = /new URL\(\s*["']\.\/node_modules\/@heroui\/react["']/.test(text);
  if (!/sharedTailwindVariants/.test(text) || own === nextToKit) {
    problems.push(
      `${name}: aliases tailwind-variants in a way this check does not know; teach packages/academorix/cli/src/core/scripts/check/check-tailwind-variants.script.mjs which copy it picks`,
    );
    return;
  }
  const pkgJsonPath = join(root, dir, "package.json");
  let target;
  let label;
  if (own) {
    const found = resolveFrom(pkgJsonPath, "tailwind-variants");
    target = found ? dirname(found.pkgJson) : null;
    label = "own copy";
  } else {
    const kit = resolveFrom(pkgJsonPath, "@heroui/react");
    if (!kit) return;
    target = join(dirname(kit.pkgJson), "..", "..", "..", "tailwind-variants");
    label = `next to @heroui/react@${readJson(kit.pkgJson).version}`;
  }
  if (!target || !existsSync(join(target, "package.json"))) {
    rows.push({
      dir,
      via: `(vite alias: ${label})`,
      version: "-",
      range: "no copy there",
      ok: true,
    });
    return;
  }
  const version = versionAt(join(target, "package.json"));
  const where = relative(root, realpathSync(target));
  let ok = true;
  for (const { lib, range } of shared)
    if (!satisfies(version, range)) {
      ok = false;
      problems.push(
        `${name}: aliases tailwind-variants to ${version} (${label}, ${where}), outside ${lib}'s ${range}`,
      );
    }
  if (shared.length > 0) {
    const entry = join(target, "dist", "index.js");
    const error = existsSync(entry) ? await probe(entry) : "no dist/index.js";
    if (error) {
      ok = false;
      problems.push(
        `${name}: aliases tailwind-variants to ${version} (${label}), which throws on a custom twMergeConfig: ${error}`,
      );
    }
  }
  // Libraries that pin a copy of their own get the alias target instead (one copy in the bundle).
  const overridden = pinned.filter((p) => !satisfies(version, p.range));
  rows.push({
    dir,
    via: `(vite alias → ${label})`,
    version,
    range: [
      shared.map((x) => `${x.lib} ${x.range}`).join(", ") || "no shared user",
      ...overridden.map((x) => `overrides ${x.lib}'s pin ${x.range}`),
    ].join("; "),
    ok,
  });
}

/** Checks every workspace package; returns { rows, problems } (rows describe what was resolved). */
export async function checkWorkspace(root) {
  const rows = [];
  const problems = [];
  const extensions = extensionRanges(root);
  for (const name of PEER_EXTENSIONS)
    if (!extensions[name])
      problems.push(
        `pnpm-workspace.yaml: packageExtensions must give ${name} a tailwind-variants peer (its stub declares none)`,
      );
  for (const dir of workspacePackages(root)) {
    const pkgJsonPath = join(root, dir, "package.json");
    const pkg = readJson(pkgJsonPath);
    const declared = new Set(DEP_FIELDS.flatMap((f) => Object.keys(pkg[f] ?? {})));
    const libs = LIBRARIES.filter((l) => declared.has(l));
    if (libs.length === 0) continue;

    // The workspace package's own copy, when it lists one.
    if (declared.has("tailwind-variants")) {
      const own = resolveFrom(pkgJsonPath, "tailwind-variants");
      if (!own) {
        problems.push(`${dir}: lists tailwind-variants but it is not installed (run pnpm install)`);
      } else {
        const version = versionAt(own.pkgJson);
        const error = own.entry ? await probe(own.entry) : "no entry point";
        rows.push({ dir, via: "(own)", version, range: "catalog", ok: !error });
        if (error)
          problems.push(
            `${dir}: its own tailwind-variants ${version} throws on a custom twMergeConfig: ${error}`,
          );
      }
    }

    /** Libraries that load the app's copy (a peer or packageExtensions range), for the alias check. */
    const shared = [];
    /** Libraries that pin their own copy (the alias may override it). */
    const pinned = [];
    for (const lib of libs) {
      const found = resolveFrom(pkgJsonPath, lib);
      if (!found) {
        // A peer-only declaration in a shared package: the app that installs it is checked instead.
        rows.push({ dir, via: lib, version: "-", range: "not installed here", ok: true });
        continue;
      }
      const libPkg = readJson(found.pkgJson);
      let { range, kind } = declaredRange(libPkg);
      if (!range && extensions[lib]) {
        range = extensions[lib];
        kind = "peer, packageExtensions";
      }
      if (range && kind !== "dependency") shared.push({ lib: `${lib}@${libPkg.version}`, range });
      if (range && kind === "dependency") pinned.push({ lib: `${lib}@${libPkg.version}`, range });
      const tv = resolveFrom(found.pkgJson, "tailwind-variants");
      if (!tv) {
        if (range)
          problems.push(
            `${dir}: ${lib}@${libPkg.version} declares tailwind-variants ${range} but none resolves from it`,
          );
        rows.push({
          dir,
          via: `${lib}@${libPkg.version}`,
          version: "-",
          range: range ?? "does not use it",
          ok: !range,
        });
        continue;
      }
      const version = versionAt(tv.pkgJson);
      const where = relative(root, dirname(tv.pkgJson));
      let ok = true;
      if (PEER_EXTENSIONS.includes(lib) && tv.hoisted) {
        ok = false;
        problems.push(
          `${dir}: ${lib}@${libPkg.version} reaches tailwind-variants ${version} through the hoist (${where}), not its own link: check its packageExtensions peer`,
        );
      }
      if (range && !satisfies(version, range)) {
        ok = false;
        problems.push(
          `${dir}: ${lib}@${libPkg.version} declares tailwind-variants ${range} (${kind}) but resolves ${version} (${where})`,
        );
      }
      if (kind !== "dependency") {
        const error = tv.entry ? await probe(tv.entry) : "no entry point";
        if (error) {
          ok = false;
          problems.push(
            `${dir}: ${lib}@${libPkg.version} resolves tailwind-variants ${version} (${where}), which throws on a custom twMergeConfig: ${error}`,
          );
        }
      }
      rows.push({
        dir,
        via: `${lib}@${libPkg.version}`,
        version,
        range: range ? `${range} (${kind})` : "undeclared",
        ok,
      });
    }
    await checkViteAlias(root, dir, shared, rows, problems, pinned);
  }
  return { rows, problems };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({ options: { root: { type: "string" } } });
  const root = resolve(
    values.root ??
      join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "..", ".."),
  );
  const { rows, problems } = await checkWorkspace(root);
  for (const r of rows)
    console.log(
      `${r.ok ? "ok  " : "FAIL"} ${r.dir.padEnd(28)} ${r.via.padEnd(34)} tailwind-variants ${String(r.version).padEnd(7)} ${r.range}`,
    );
  if (problems.length > 0) {
    console.error(`\ntailwind-variants check failed (ACA-1995, ACA-2379):`);
    for (const p of problems) console.error(`  - ${p}`);
    console.error(
      `\nKeep the default catalog's tailwind-variants on a 3.x every HeroUI user accepts (pnpm-workspace.yaml).`,
    );
    process.exit(1);
  }
  console.log(
    `\ntailwind-variants check passed: ${rows.length} resolutions in ${new Set(rows.map((r) => r.dir)).size} packages.`,
  );
}
