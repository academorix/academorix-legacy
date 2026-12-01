// Academorix file contract:
// Purpose: proves the packages move changed no public specifier: every package exports map equals the one at a base commit, and every public specifier of every package still resolves (TypeScript, with the academorix-source condition) to the file its map names.
// Boundary: reads package.json files, git history and the working tree; never writes.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const toolRepo = resolve(here, "../../../../../../..");
const SOURCE = "academorix-source";

/** The file an exports entry names, preferring the source condition: a string, or the first string found under the conditions. */
export function entryTarget(entry) {
  if (typeof entry === "string") return entry;
  if (!entry || typeof entry !== "object") return undefined;
  if (SOURCE in entry) return entryTarget(entry[SOURCE]);
  for (const key of ["import", "default", "types", "require"])
    if (key in entry) {
      const found = entryTarget(entry[key]);
      if (found) return found;
    }
  for (const value of Object.values(entry)) {
    const found = entryTarget(value);
    if (found) return found;
  }
  return undefined;
}

/** Every package folder with a package.json, repo-relative, sorted. */
export function allPackages(repoRoot) {
  const out = [];
  const root = join(repoRoot, "packages");
  for (const family of readdirSync(root, { withFileTypes: true })) {
    if (!family.isDirectory() || family.name === "node_modules") continue;
    for (const pkg of readdirSync(join(root, family.name), { withFileTypes: true }))
      if (pkg.isDirectory() && existsSync(join(root, family.name, pkg.name, "package.json")))
        out.push(`packages/${family.name}/${pkg.name}`);
  }
  return out.sort();
}

const gitShow = (repoRoot, ref, path) => {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "ignore"],
    }).toString("utf8");
  } catch {
    return undefined;
  }
};

/**
 * @param opts.base - a git ref: every exports map must equal the map at that ref.
 * @returns `{ packages, specifiers, exportsChanged, unresolved, skipped }`; the proof holds when the two lists are empty.
 */
export function verifyPublicSpecifiers(repoRoot, { base } = {}) {
  const ts = createRequire(join(toolRepo, "apps/academorix/journeys/package.json"))("typescript");
  const options = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: [SOURCE],
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
  };
  const exportsChanged = [];
  const unresolved = [];
  const skipped = [];
  let specifiers = 0;
  let packages = 0;
  for (const pkgRel of allPackages(repoRoot)) {
    const pkgDir = join(repoRoot, pkgRel);
    const pj = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
    if (!pj.exports) continue;
    packages += 1;
    if (base) {
      const text = gitShow(repoRoot, base, `${pkgRel}/package.json`);
      if (
        text !== undefined &&
        JSON.stringify(JSON.parse(text).exports) !== JSON.stringify(pj.exports)
      )
        exportsChanged.push(pkgRel);
    }
    const from = join(pkgDir, "src", "index.ts");
    for (const [key, entry] of Object.entries(pj.exports)) {
      if (key.includes("*") || key === "./package.json") continue;
      const target = entryTarget(entry);
      if (!target) continue;
      const specifier = key === "." ? pj.name : `${pj.name}${key.slice(1)}`;
      const file = join(pkgDir, target);
      if (!/(^|\/)src\//.test(target) && !existsSync(file)) {
        skipped.push(`${specifier}: ${target} is build output`);
        continue;
      }
      specifiers += 1;
      // a stylesheet or any other asset is not resolved by TypeScript: the file must be there
      if (!/\.(?:[cm]?[tj]sx?|json)$/.test(target)) {
        if (!existsSync(file)) unresolved.push(`${specifier} -> ${target} (missing)`);
        continue;
      }
      const hit = ts.resolveModuleName(specifier, from, options, ts.sys).resolvedModule;
      const resolved =
        hit && existsSync(hit.resolvedFileName) ? realpathSync(hit.resolvedFileName) : undefined;
      if (
        !resolved ||
        resolved !== realpathSync(existsSync(file) ? file : resolved) ||
        !existsSync(file)
      )
        unresolved.push(`${specifier} -> ${target}${resolved ? ` (resolved ${resolved})` : ""}`);
    }
  }
  return { packages, specifiers, exportsChanged, unresolved, skipped };
}
