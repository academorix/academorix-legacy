// Structure Wave D (cbc6fc6270:docs/plans/structure-v2.md): source aliases for a bundler that has no option for a
// custom export condition (Turbopack in apps/academorix/landing and apps/sites/sites). Vite, Metro, tsc, Vitest and Node read
// the `academorix-source` condition itself; this is the same mapping, written out as aliases.
//
//   import { sourceAliases } from "./source-aliases.script.mjs";
//   turbopack: { resolveAlias: { ...sourceAliases(import.meta.dirname) } }
//
// Returns one entry per export of every workspace package the app reaches (its own dependencies and
// theirs), e.g. { "@academorix/api/react": "./node_modules/@academorix/api/src/react/index.tsx" }. A
// package the app does not list itself is reached through the package that does
// (./node_modules/@academorix/api/node_modules/@academorix/audit/…), which is where pnpm links it.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const CONDITION = "academorix-source";

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** name → manifest of every workspace package under packages/<family>/<name>. */
function workspacePackages() {
  const out = new Map();
  const base = join(root, "packages");
  for (const family of readdirSync(base, { withFileTypes: true })) {
    if (!family.isDirectory()) continue;
    for (const entry of readdirSync(join(base, family.name), { withFileTypes: true })) {
      const manifest = join(base, family.name, entry.name, "package.json");
      if (!entry.isDirectory() || !existsSync(manifest)) continue;
      const pkg = readJson(manifest);
      if (typeof pkg.name === "string") out.set(pkg.name, pkg);
    }
  }
  return out;
}

const workspaceDeps = (pkg, packages, withDev) =>
  Object.keys({ ...pkg.dependencies, ...(withDev ? pkg.devDependencies : {}) }).filter((name) =>
    packages.has(name),
  );

/**
 * @param {string} appDir the app's directory (the one holding its package.json and node_modules)
 * @returns {Record<string, string>} import specifier → path of its source file, relative to `appDir`
 */
export function sourceAliases(appDir) {
  const packages = workspacePackages();
  const aliases = {};
  const seen = new Set();
  // Breadth first, so a package the app lists itself gets the shortest path.
  const queue = workspaceDeps(readJson(join(appDir, "package.json")), packages, true).map(
    (name) => ({ name, at: `./node_modules/${name}` }),
  );
  while (queue.length > 0) {
    const { name, at } = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const pkg = packages.get(name);
    for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
      const source = target && typeof target === "object" ? target[CONDITION] : undefined;
      if (typeof source !== "string" || subpath.includes("*")) continue;
      aliases[subpath === "." ? name : `${name}${subpath.slice(1)}`] = `${at}${source.slice(1)}`;
    }
    for (const dep of workspaceDeps(pkg, packages, false))
      queue.push({ name: dep, at: `${at}/node_modules/${dep}` });
  }
  return aliases;
}
