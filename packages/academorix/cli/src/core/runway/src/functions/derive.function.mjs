// Derived triggers for runway.yaml units (design cbc6fc6270:docs/plans/runway-standard-design-2026-11-17.md section 6,
// contract cbc6fc6270:docs/plans/runway-standard-implementation-2026-11-17.md section 5). Imported by deploy-plan.mjs
// and the shadow tool; not run by hand: `import { workspacePackages, deriveTriggers } from "./derive.function.mjs"`.
//
//   - workspacePackages(root): every pnpm workspace package, from the `packages` globs of
//     pnpm-workspace.yaml and each package.json, with the workspace packages it depends on;
//   - deriveTriggers(root, doc): the globs a unit reacts to: its own folders, the transitive workspace
//     dependency closure of its own package(s), and `paths.extra`. Replaces version 1's hand-written
//     `paths.triggers`, which had to list that closure by hand. An `extra` entry that is exactly the folder
//     glob of a workspace package (`apps/academorix/console/**`) means "this package is an input" (the desktop shell embeds
//     the console build), so that package's closure counts too.
//
// No dependency beyond `yaml`: the globs are expanded with the lib's file listing and glob matcher, so
// the check and the plan agree on what a pattern means. Never reads node_modules.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";

import { listFiles, matchesAny } from "#core/runway/functions/runway-lib.function.mjs";

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/** The `packages` globs of pnpm-workspace.yaml ([] when the file is missing or unreadable). */
function workspaceGlobs(root) {
  const p = join(resolve(root), "pnpm-workspace.yaml");
  if (!existsSync(p)) return [];
  try {
    const globs = parse(readFileSync(p, "utf8"))?.packages;
    return Array.isArray(globs) ? globs.filter((g) => typeof g === "string") : [];
  } catch {
    return [];
  }
}

/** A workspace glob as a plain folder glob: no leading `./`, no trailing `/`. */
const folderGlob = (g) => g.replace(/^\.\//, "").replace(/\/+$/, "");

/**
 * Every workspace package of the tree.
 * @returns {Map<string, { dir: string, dependencies: string[] }>} name -> repo-relative folder and the
 *   names of the workspace packages it depends on (dependencies, devDependencies, peerDependencies,
 *   optionalDependencies), sorted, never itself.
 */
export function workspacePackages(root) {
  const abs = resolve(root);
  const globs = workspaceGlobs(abs).map(folderGlob);
  const include = globs.filter((g) => !g.startsWith("!"));
  const exclude = globs.filter((g) => g.startsWith("!")).map((g) => g.slice(1));

  // A package folder is a folder that holds a package.json and matches a glob; the repo root is not one.
  const dirs = listFiles(abs)
    .filter((f) => f.endsWith("/package.json"))
    .map((f) => dirname(f))
    .filter((d) => matchesAny(d, include) && !matchesAny(d, exclude))
    .sort();

  const found = new Map(); // name -> { dir, manifest }
  for (const dir of dirs) {
    const manifest = readJson(join(abs, dir, "package.json"));
    if (typeof manifest?.name !== "string" || found.has(manifest.name)) continue;
    found.set(manifest.name, { dir, manifest });
  }

  const out = new Map();
  for (const [name, { dir, manifest }] of found) {
    const deps = new Set();
    for (const field of DEP_FIELDS)
      for (const dep of Object.keys(manifest[field] ?? {}))
        if (dep !== name && found.has(dep)) deps.add(dep);
    out.set(name, { dir, dependencies: [...deps].sort() });
  }
  return out;
}

const cleanDir = (d) => d.replace(/^\.\//, "").replace(/\/+$/, "");

/**
 * The globs a unit reacts to.
 * Version 2: `<own folder>/**` for each folder of `paths.own`, then `<dir>/**` of every workspace
 * package in the transitive dependency closure of the packages that live in those folders (a package
 * under an own folder counts as the unit's own), then `paths.extra`. A unit with no package.json (a
 * Python worker, a Tauri shell) has an empty closure and only its folders and extras.
 * Version 1: `paths.triggers` as written, `packages: []`.
 *
 * `packages` (third argument) is a `workspacePackages(root)` result, passed by a caller that derives
 * many units so the tree is read once.
 * @returns {{ globs: string[], packages: string[], extra: string[], own: string[] }}
 *   `packages`: the whole closure by name, the unit's own packages first; `own`: only the packages
 *   found in `paths.own` (the first one is the package a `pnpm --filter` line names).
 */
export function deriveTriggers(root, doc, packages = workspacePackages(root)) {
  if (doc?.version !== 2)
    return { globs: [...(doc?.paths?.triggers ?? [])], packages: [], extra: [], own: [] };

  const ownDirs = (doc.paths?.own ?? []).map(cleanDir);
  const extra = [...(doc.paths?.extra ?? [])];
  const inOwn = (dir) => ownDirs.some((o) => dir === o || dir.startsWith(`${o}/`));

  const own = [...packages]
    .filter(([, p]) => inOwn(p.dir))
    .map(([name]) => name)
    .sort();

  // `extra` entries that name a whole workspace package are inputs of the unit: their closure counts as well.
  const byDir = new Map([...packages].map(([name, p]) => [p.dir, name]));
  const viaExtra = extra
    .map((g) => /^(.+)\/\*\*$/.exec(g)?.[1])
    .map((dir) => (dir ? byDir.get(cleanDir(dir)) : undefined))
    .filter((name) => name && !own.includes(name));

  const seen = new Set([...own, ...viaExtra]);
  const queue = [...own, ...viaExtra];
  while (queue.length) {
    const name = queue.shift();
    for (const dep of packages.get(name)?.dependencies ?? [])
      if (!seen.has(dep)) {
        seen.add(dep);
        queue.push(dep);
      }
  }
  const others = [...seen].filter((n) => !own.includes(n));
  others.sort((a, b) => packages.get(a).dir.localeCompare(packages.get(b).dir));

  const globs = [];
  const add = (g) => {
    if (!globs.includes(g)) globs.push(g);
  };
  for (const dir of ownDirs) add(`${dir}/**`);
  for (const name of others) {
    const dir = packages.get(name).dir;
    if (!inOwn(dir)) add(`${dir}/**`); // an own folder's glob already covers a package inside it
  }
  for (const g of extra) add(g);

  return { globs, packages: [...own, ...others], extra, own };
}
