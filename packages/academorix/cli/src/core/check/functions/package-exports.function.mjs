// Academorix file contract:
// Purpose: find every package.json `exports` target that points at nothing (ACA-2958): a source or asset target whose file is
// missing, and a `dist/` target no build entry produces.
// Boundary: read-only; walks packages/, apps/, services/ and tools/ for package.json files and reads each package's tsdown config as text.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";

/** The folders that hold workspaces. */
export const WORKSPACE_ROOTS = ["packages", "apps", "services", "tools"];

/** Build configs a package may carry; the first one found names its entries. */
const BUILD_CONFIGS = ["tsdown.config.ts", "tsdown.config.mts", "tsdown.config.mjs"];

const SKIP = new Set(["node_modules", "dist", "build", "coverage"]);

/** The package.json files under the workspace roots (never node_modules, dist or a dot folder). */
export function packageJsonFiles(root) {
  const out = [];
  const walk = (dir) => {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (SKIP.has(name) || name.startsWith(".")) continue;
      const path = join(dir, name);
      let stat;
      try {
        stat = statSync(path);
      } catch {
        continue;
      }
      if (stat.isDirectory()) walk(path);
      else if (name === "package.json") out.push(path);
    }
  };
  for (const r of WORKSPACE_ROOTS) if (existsSync(join(root, r))) walk(join(root, r));
  return out.sort();
}

/** Every string target of an exports value (a string, a condition object, or an array of either), with its subpath. */
export function exportTargets(exportsField) {
  const out = [];
  const visit = (subpath, value) => {
    if (typeof value === "string") out.push({ subpath, target: value });
    else if (Array.isArray(value)) for (const v of value) visit(subpath, v);
    else if (value && typeof value === "object") {
      const keys = Object.keys(value);
      const isMap = keys.length > 0 && keys.every((k) => k === "." || k.startsWith("./"));
      for (const k of keys) visit(isMap ? k : subpath, value[k]);
    }
  };
  if (typeof exportsField === "string" || Array.isArray(exportsField)) visit(".", exportsField);
  else visit(".", exportsField ?? {});
  return out;
}

/** Turn one glob (`*`, `**`, `?`) into a RegExp over a posix path. */
function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
        i += glob[i + 2] === "/" ? 2 : 1;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** The files under `dir` (posix paths relative to it), never node_modules or dist. */
function filesUnder(dir) {
  const out = [];
  const walk = (d, prefix) => {
    let names;
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      if (SKIP.has(n)) continue;
      const p = join(d, n);
      let stat;
      try {
        stat = statSync(p);
      } catch {
        continue;
      }
      if (stat.isDirectory()) walk(p, `${prefix}${n}/`);
      else out.push(`${prefix}${n}`);
    }
  };
  walk(dir, "");
  return out;
}

/**
 * The entry files a package's tsdown config builds, as posix paths relative to the package.
 * Reads the `entry: [ ... ]` string list as text (no config is executed); a `!` entry removes matches, a glob is expanded.
 * Returns null when the package has no tsdown config, and { entries: [], unreadable: true } when the config names no string list.
 */
export function buildEntries(packageDir) {
  const config = BUILD_CONFIGS.map((c) => join(packageDir, c)).find((p) => existsSync(p));
  if (!config) return null;
  // Comments go, strings stay: a glob such as "src/**/*.test.ts" holds a block-comment opener.
  const text = readFileSync(config, "utf8").replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (_, str) => str ?? "",
  );
  const block = /\bentry\s*:\s*(\[[\s\S]*?\])/.exec(text);
  if (!block) return { entries: [], unreadable: true };
  const patterns = [...block[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
  const include = patterns.filter((p) => !p.startsWith("!"));
  const exclude = patterns.filter((p) => p.startsWith("!")).map((p) => globToRegExp(p.slice(1)));
  const files = filesUnder(packageDir);
  const entries = new Set();
  for (const p of include) {
    const plain = p.replace(/^\.\//, "");
    if (/[*?]/.test(plain)) {
      const re = globToRegExp(plain);
      for (const f of files) if (re.test(f)) entries.add(f);
    } else entries.add(plain);
  }
  return {
    entries: [...entries].filter((e) => !exclude.some((re) => re.test(e))).sort(),
    unreadable: false,
  };
}

/** Deepest folder that holds every entry (the base an unbundled build keeps paths relative to). */
function commonBase(entries) {
  const dirs = entries.map((e) => posix.dirname(e).split("/"));
  const base = [];
  for (let i = 0; i < Math.min(...dirs.map((d) => d.length)); i++) {
    if (dirs.every((d) => d[i] === dirs[0][i])) base.push(dirs[0][i]);
    else break;
  }
  return base.join("/") || ".";
}

const DIST_OUTPUT = /\.(?:d\.[cm]?ts|[cm]?js)$/;
const DECLARATION = /\.d\.[cm]?ts$/;

/** The dist paths (without extension, relative to dist/) the entries build to. */
function outputStems(entries) {
  const base = commonBase(entries);
  return new Set(entries.map((e) => posix.relative(base, e).replace(/\.(?:[cm]?[jt]sx?)$/, "")));
}

/**
 * Findings for one package.json: { package, subpath, target, rule, message }.
 *   missing-target   a source or asset target whose file does not exist
 *   no-build-entry   a dist/ target that no entry of the package's tsdown config builds
 *   no-build-config  a dist/ target in a package with no tsdown config
 */
export function packageExportFindings(root, packageJsonPath) {
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(packageJsonPath, "utf8"));
  } catch {
    return [];
  }
  if (!pkg.exports) return [];
  const dir = dirname(packageJsonPath);
  const rel = relative(root, dir).split("\\").join("/") || ".";
  const out = [];
  let build;
  for (const { subpath, target } of exportTargets(pkg.exports)) {
    if (!target.startsWith("./")) continue;
    const add = (rule, message) => out.push({ package: rel, subpath, target, rule, message });
    if (target.includes("*")) {
      const prefix = target.slice(0, target.indexOf("*"));
      const folder = prefix.endsWith("/") ? prefix : posix.dirname(prefix);
      if (!target.startsWith("./dist/") && !existsSync(join(dir, folder)))
        add("missing-target", `${subpath} → ${target}: folder ${folder} does not exist`);
      continue;
    }
    if (target.startsWith("./dist/")) {
      if (!DIST_OUTPUT.test(target)) continue; // an asset copied into dist by the build: nothing to compare
      build ??= buildEntries(dir);
      if (build === null) {
        add(
          "no-build-config",
          `${subpath} → ${target}: the package has no tsdown config that builds dist/`,
        );
        continue;
      }
      if (build.unreadable || build.entries.length === 0) {
        add(
          "no-build-entry",
          `${subpath} → ${target}: tsdown.config.ts names no readable entry list`,
        );
        continue;
      }
      const stem = target.slice("./dist/".length).replace(DECLARATION, "").replace(DIST_OUTPUT, "");
      if (!outputStems(build.entries).has(stem))
        add(
          "no-build-entry",
          `${subpath} → ${target}: no tsdown entry builds it (entries: ${build.entries.join(", ")})`,
        );
      continue;
    }
    if (!existsSync(join(dir, target)))
      add("missing-target", `${subpath} → ${target}: file does not exist`);
  }
  return out;
}

/** Every finding under the repository root, sorted by package then subpath. */
export function scanPackageExports(root) {
  return packageJsonFiles(root)
    .flatMap((p) => packageExportFindings(root, p))
    .sort((a, b) =>
      a.package === b.package
        ? a.subpath < b.subpath
          ? -1
          : a.subpath > b.subpath
            ? 1
            : a.target < b.target
              ? -1
              : 1
        : a.package < b.package
          ? -1
          : 1,
    );
}
