// The backend must not reach a UI package (hotfix ACA-2850, 29 Nov 2026).
//
// All services run from one Node bundle. A shared package that imports `@academorix/ui` (or any React
// UI package) drags that package into the bundle's runtime, where it is not installed: staging died at
// startup with ERR_MODULE_NOT_FOUND '@academorix/ui' (`@academorix/logic` re-exported `initialsOf` from
// `@academorix/ui/names`; `@academorix/emails` read `defaultCastId` from `@academorix/ui/person`).
//
// The rule: nothing the backend bundle reaches may depend on or import
//   - `@academorix/ui`, `@academorix/web-ui`,
//   - `@heroui/*`, `@heroui-pro/*`,
//   - `react-native`, `react-native-*`, `@react-native/*`, `@react-native-*/*`,
//   - `react`, `react-dom`, unless `services/package.json` declares that package itself. It does today
//     for `react` and `react-dom`: the emails and the PDFs are rendered on the server. What the backend
//     reaches may use what the backend declares, never more.
//
// "Reaches" is the production dependency closure of `services/package.json`, read at the granularity the
// bundler uses: the walk starts at every source file of `services/` and at every entry of `EXTRA_ROOTS`
// (shared kits the apps and the backend both take, so they stay backend-safe before a service lists
// them), follows each value import, re-export, dynamic `import()` and `require()` through relative
// paths and through workspace packages (resolved the way the build does: `services/tsconfig.json`
// `paths`, then the package's `exports` under the `academorix-source` condition, then `main`), and
// stops at third-party packages. So a package's `./web` or `./native` entry that no service imports
// (`@academorix/forms`) is not part of the bundle and is not read.
//
// Findings: `ui-import` (a reached file imports a UI package) and `ui-dependency` (a reached package
// lists one in `dependencies` / `optionalDependencies`). Type-only imports are erased and pass; test
// files are not part of a bundle and are not roots.
//
// A second rule keeps the bundle startable (second hotfix, ACA-2850, 29 Nov 2026): Encore bundles a
// workspace package only where a tsconfig `paths` entry maps the import to source. The bundler reads
// the `paths` of the tsconfig nearest to the IMPORTING file, so a package under `packages/` that
// value-imports another workspace package needs its own `paths` entry for it (`packages/figentra/db`
// and `packages/academorix/api` have them). Without one the import stays external, and Node loads the
// package's `exports` default, `dist/index.mjs`, which a production build never creates: staging died
// again with ERR_MODULE_NOT_FOUND '@academorix/domain/dist/index.mjs' (`@academorix/emails` imported
// `defaultCastId` from `@academorix/domain` with no `paths` in its tsconfig). The finding is
// `unbundled-workspace-import`.
//
// A third entry point reads the real output: `--bundle <main.mjs>` (and `--externals <list>`) fails
// when the built bundle, or the build's list of external packages, names a `@academorix/*` or
// `@figentra/*` package at all. Nothing of the workspace may be resolved at runtime.
//
//   node packages/academorix/cli/src/core/scripts/deploy/check-backend-closure.mjs [--root <repo root>] [--bundle <main.mjs>]... [--externals <file>]...
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** Shared kits that must stay backend-safe even before a service lists them. */
export const EXTRA_ROOTS = ["@academorix/logic"];

/** Is this package name a UI package? (`react` and `react-dom` are judged against the services list.) */
export function isUiPackage(name) {
  return (
    name === "@academorix/ui" ||
    name === "@academorix/web-ui" ||
    name.startsWith("@heroui/") ||
    name.startsWith("@heroui-pro/") ||
    name === "react-native" ||
    name.startsWith("react-native-") ||
    name.startsWith("@react-native/") ||
    name.startsWith("@react-native-") ||
    name === "react" ||
    name === "react-dom"
  );
}

/** `@scope/pkg/sub` -> `@scope/pkg`, `pkg/sub` -> `pkg`. */
export function packageNameOf(specifier) {
  return specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : specifier.split("/")[0];
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".turbo",
  ".encore",
  "encore.gen",
  "scripts",
  "__tests__",
  "docs",
]);
const CODE = /\.[cm]?[tj]sx?$/;
const isTest = (f) =>
  /\.(test|spec|stories)\.[cm]?[tj]sx?$/.test(f) ||
  /\.config\.[cm]?[tj]s$/.test(f) ||
  f.endsWith(".d.ts");

/** Value imports of `source` (comments skipped): [{ specifier, line }]. */
export function importsOf(source) {
  // A comment line never holds an import: blank it, keeping the line numbers.
  const text = source
    .split("\n")
    .map((l) => (/^\s*(\*|\/\/|\/\*)/.test(l) ? "" : l))
    .join("\n");
  const found = [];
  const at = (index) => text.slice(0, index).split("\n").length;
  // `import x from "p"`, `import { a } from "p"`, `import "p"`, `export { a } from "p"`, `export * from "p"`.
  const stat = /(^|\n)\s*(?:import|export)(?!\s+type\b)(?:\s+[^"';]*?\s+from)?\s*["']([^"']+)["']/g;
  let m;
  while ((m = stat.exec(text))) {
    // `import { type A, type B } from "p"` is erased too.
    const named = m[0].match(/\{([^}]*)\}/)?.[1];
    if (named && named.split(",").every((n) => !n.trim() || /^type\s/.test(n.trim()))) continue;
    found.push({ specifier: m[2], line: at(m.index + m[1].length) });
  }
  // `import("p")` (not `typeof import("p")`, a type), `require("p")`, `lazyRequire<…>("p")`.
  const dyn =
    /(?<!typeof\s)\bimport\(\s*["']([^"']+)["']\s*\)|\b(?:require|lazyRequire)(?:<[^>()]*(?:\([^)]*\)[^>()]*)*>)?\(\s*["']([^"']+)["']/g;
  while ((m = dyn.exec(text))) found.push({ specifier: m[1] ?? m[2], line: at(m.index) });
  return found;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const isFile = (p) => existsSync(p) && statSync(p).isFile();

/** Every workspace package under `packages/` (nested ones too): name -> { name, dir, json }. */
function workspacePackages(root) {
  const out = new Map();
  const walk = (dir, depth) => {
    if (depth > 3 || !existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (!statSync(p).isDirectory()) continue;
      const manifest = join(p, "package.json");
      if (existsSync(manifest)) {
        const json = readJson(manifest);
        if (json.name) out.set(json.name, { name: json.name, dir: p, json });
      }
      walk(p, depth + 1);
    }
  };
  walk(join(root, "packages"), 0);
  return out;
}

function* sourceFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
      if (existsSync(join(dir, e.name, "package.json"))) continue; // a nested package is reached by import
      yield* sourceFiles(join(dir, e.name));
    } else if (CODE.test(e.name) && !isTest(e.name)) yield join(dir, e.name);
  }
}

const prodEdges = (json) => [
  ...Object.keys(json.dependencies ?? {}),
  ...Object.keys(json.optionalDependencies ?? {}),
];

const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".jsx"];

/** A path as written in an import -> the source file it names, or null. */
function fileOf(base) {
  if (isFile(base)) return base;
  // `./a.js` written for `./a.ts`.
  const bare = base.replace(/\.[cm]?jsx?$/, "");
  for (const ext of EXTENSIONS) if (isFile(bare + ext)) return bare + ext;
  for (const ext of EXTENSIONS)
    if (isFile(join(base, `index${ext}`))) return join(base, `index${ext}`);
  return null;
}

/** The target of an `exports` entry under the source condition; a built path falls back to `src/`. */
function pickExport(target, dir) {
  if (typeof target === "string") {
    const direct = fileOf(join(dir, target));
    if (direct) return direct;
    const built = target.replace(/^\.\/dist\//, "./src/").replace(/\.d?\.?m?js$/, "");
    return fileOf(join(dir, built));
  }
  if (Array.isArray(target)) {
    for (const t of target) {
      const f = pickExport(t, dir);
      if (f) return f;
    }
    return null;
  }
  if (target && typeof target === "object") {
    for (const cond of ["academorix-source", "import", "default", "node", "require"])
      if (cond in target) {
        const f = pickExport(target[cond], dir);
        if (f) return f;
      }
  }
  return null;
}

/**
 * A tsconfig as JSON: comments and trailing commas are allowed in the file. Strings are skipped, so a
 * `paths` key such as "@academorix/*" is not read as the start of a block comment.
 */
function readJsonc(file) {
  const text = readFileSync(file, "utf8");
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/**
 * The `paths` of a tsconfig as { key, star, prefix, suffix, targets, base }, following `extends` like
 * TypeScript does: the nearest `paths` wins whole, and its targets resolve against the config that
 * wrote them (or its `baseUrl`).
 */
function aliasesOfConfig(file, depth = 0) {
  if (depth > 5 || !isFile(file)) return [];
  let config;
  try {
    config = readJsonc(file);
  } catch {
    return [];
  }
  const options = config.compilerOptions ?? {};
  if (options.paths) {
    const base = options.baseUrl ? resolve(dirname(file), options.baseUrl) : dirname(file);
    return Object.entries(options.paths).map(([key, targets]) => {
      const [prefix, suffix] = key.includes("*") ? key.split("*") : [key, ""];
      return { key, star: key.includes("*"), prefix, suffix, targets, base };
    });
  }
  const parent = typeof config.extends === "string" ? config.extends : null;
  if (parent?.startsWith(".")) {
    const next = resolve(dirname(file), parent);
    return aliasesOfConfig(next.endsWith(".json") ? next : `${next}.json`, depth + 1);
  }
  return [];
}

/** `services/tsconfig.json` `paths` (Encore follows these for the services' own sources). */
function pathAliases(root) {
  return aliasesOfConfig(join(root, "services", "tsconfig.json"));
}

/**
 * The tsconfig the bundler reads for `file`: the nearest `tsconfig.json` going up, not past `root`.
 * Returns { config, aliases } (`config` is null when there is none).
 */
function tsconfigFor(file, root, cache) {
  const dir = dirname(file);
  if (cache.has(dir)) return cache.get(dir);
  const config = join(dir, "tsconfig.json");
  let found;
  if (isFile(config)) found = { config, aliases: aliasesOfConfig(config) };
  else if (dir === root || dirname(dir) === dir) found = { config: null, aliases: [] };
  else found = tsconfigFor(join(dirname(dir), "x"), root, cache);
  cache.set(dir, found);
  return found;
}

/** The file a `paths` entry maps `specifier` to, or null (then the import stays external). */
function matchAlias(specifier, aliases) {
  for (const a of aliases) {
    if (!a.star && a.key !== specifier) continue;
    if (a.star && !(specifier.startsWith(a.prefix) && specifier.endsWith(a.suffix))) continue;
    if (a.star && a.key === "@academorix/*" && specifier.slice(a.prefix.length).includes("/"))
      continue; // the catch-all names a package, not a subpath
    const star = a.star ? specifier.slice(a.prefix.length, specifier.length - a.suffix.length) : "";
    for (const t of a.targets) {
      const f = fileOf(resolve(a.base, t.replace("*", star)));
      if (f) return f;
    }
  }
  return null;
}

/**
 * A workspace import -> the file it loads, or null when it cannot be told (then the whole package is
 * read, the safe side).
 */
function resolveWorkspace(specifier, pkg, aliases) {
  const mapped = matchAlias(specifier, aliases);
  if (mapped) return mapped;
  const sub = specifier.slice(pkg.name.length);
  const key = sub === "" ? "." : `.${sub}`;
  const ex = pkg.json.exports;
  if (ex && typeof ex === "object") {
    const table = Object.keys(ex).some((k) => k.startsWith(".")) ? ex : { ".": ex };
    if (key in table) return pickExport(table[key], pkg.dir);
    for (const [k, v] of Object.entries(table)) {
      if (!k.includes("*")) continue;
      const [a, b] = k.split("*");
      if (key.startsWith(a) && key.endsWith(b))
        return pickExport(
          typeof v === "string" ? v.replace("*", key.slice(a.length, key.length - b.length)) : v,
          pkg.dir,
        );
    }
    return null;
  }
  if (sub === "") {
    for (const entry of [pkg.json.main, pkg.json.module, "src/index", "index"])
      if (entry) {
        const f = fileOf(join(pkg.dir, entry));
        if (f) return f;
      }
    return null;
  }
  return fileOf(join(pkg.dir, sub)) ?? fileOf(join(pkg.dir, "src", sub));
}

/**
 * The reach and the findings. A finding is `{ rule, path, line, message, fix }`, `path` relative to
 * the root. `closure` lists the workspace packages the backend bundle reaches.
 */
export function scanBackendClosure(root) {
  const services = readJson(join(root, "services", "package.json"));
  const declared = new Set(prodEdges(services));
  const packages = workspacePackages(root);
  const aliases = pathAliases(root);
  const configs = new Map();
  const rel = (p) => relative(root, p).split(sep).join("/");
  const servicesDir = join(root, "services");

  const ownerOf = (file) => {
    let best = null;
    for (const pkg of packages.values())
      if (file.startsWith(pkg.dir + sep) && (!best || pkg.dir.length > best.dir.length)) best = pkg;
    return best;
  };

  const seen = new Set();
  const queue = [];
  const push = (f) => {
    if (f && CODE.test(f) && !seen.has(f)) {
      seen.add(f);
      queue.push(f);
    }
  };
  const pushPackage = (pkg) => {
    for (const f of sourceFiles(pkg.dir)) push(f);
  };

  for (const f of sourceFiles(servicesDir)) push(f);
  for (const name of EXTRA_ROOTS) {
    const pkg = packages.get(name);
    if (!pkg) continue;
    const ex = pkg.json.exports;
    const keys =
      ex && typeof ex === "object" ? Object.keys(ex).filter((k) => k.startsWith(".")) : ["."];
    for (const k of keys) {
      if (k.includes("*")) continue;
      push(resolveWorkspace(k === "." ? name : name + k.slice(1), pkg, []));
    }
  }

  /** Forbidden unless the backend itself declares it. */
  const forbidden = (name) => isUiPackage(name) && !declared.has(name);
  const fix =
    "Move what the backend needs into a package with no UI import (`@academorix/domain` for pure data, " +
    "`@academorix/logic` for plain helpers) and have the UI package import it from there, never the reverse.";
  const findings = [];
  const reached = new Map();

  for (let i = 0; i < queue.length; i++) {
    const file = queue[i];
    const owner = ownerOf(file);
    const label = owner ? owner.name : "services";
    if (owner) reached.set(owner.name, owner);
    for (const { specifier, line } of importsOf(readFileSync(file, "utf8"))) {
      if (specifier.startsWith(".")) {
        push(fileOf(resolve(dirname(file), specifier)));
        continue;
      }
      const name = packageNameOf(specifier);
      if (forbidden(name)) {
        findings.push({
          rule: "ui-import",
          path: rel(file),
          line,
          message: `${label} imports ${specifier}, a UI package, and the backend bundle reaches ${rel(file)}.`,
          fix,
        });
        continue;
      }
      const pkg = packages.get(name);
      if (!pkg) continue; // third-party: not walked
      // Encore bundles a workspace import only where the importing file's own tsconfig maps it.
      const own = tsconfigFor(file, root, configs);
      if (!matchAlias(specifier, own.aliases)) {
        const source = resolveWorkspace(specifier, pkg, []);
        const where = own.config ? rel(own.config) : `${rel(dirname(file))} (no tsconfig.json)`;
        const entry = source
          ? relative(own.config ? dirname(own.config) : dirname(file), source)
              .split(sep)
              .join("/")
          : "<path to its source entry>";
        findings.push({
          rule: "unbundled-workspace-import",
          path: rel(file),
          line,
          message:
            `${label} imports ${specifier}, a workspace package, but ${where} has no "paths" entry for it: ` +
            `Encore leaves it external and Node loads ${pkg.name}/dist at runtime, which a production build does not ship.`,
          fix: `Add "paths": { "${specifier}": ["${entry}"] } to ${where}, as packages/figentra/db/tsconfig.json does.`,
        });
      }
      const target = resolveWorkspace(specifier, pkg, aliases);
      if (target) push(target);
      else pushPackage(pkg);
    }
  }

  for (const pkg of reached.values())
    for (const dep of prodEdges(pkg.json))
      if (forbidden(dep))
        findings.push({
          rule: "ui-dependency",
          path: rel(join(pkg.dir, "package.json")),
          line: null,
          message: `${pkg.name} lists ${dep} in its dependencies, and the backend bundle reaches ${pkg.name}.`,
          fix,
        });
  if (existsSync(join(servicesDir, "package.json")))
    for (const dep of prodEdges(services))
      if (forbidden(dep))
        findings.push({
          rule: "ui-dependency",
          path: "services/package.json",
          line: null,
          message: `services lists ${dep} in its dependencies.`,
          fix,
        });

  findings.sort(
    (a, b) =>
      a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0) || a.rule.localeCompare(b.rule),
  );
  return { closure: [...reached.keys()].sort(), findings };
}

/** Bare module specifiers a built bundle imports: static, re-exported, dynamic and required. */
export function bundleSpecifiers(source) {
  const found = new Map();
  const at = (index) => source.slice(0, index).split("\n").length;
  const add = (specifier, index) => {
    if (!/^(node:|\.|\/|file:|data:)/.test(specifier) && !found.has(specifier))
      found.set(specifier, at(index));
  };
  let m;
  const stat = /(^|[;\n}])(\s*)(?:import|export)\s*(?:[\w*${}\s,]*?from\s*)?["']([^"'\n]+)["']/g;
  while ((m = stat.exec(source))) add(m[3], m.index + m[1].length + m[2].length);
  const dyn = /\b(?:import|require)\(\s*["']([^"'\n]+)["']\s*\)/g;
  while ((m = dyn.exec(source))) add(m[1], m.index);
  return [...found].map(([specifier, line]) => ({ specifier, line }));
}

/** Is this specifier a package of this workspace (a scope of ours, or a name under `packages/`)? */
const isWorkspaceName = (name, packages) =>
  packages.has(name) || name.startsWith("@academorix/") || name.startsWith("@figentra/");

/**
 * The built bundle, or the build's list of external packages, must not name a workspace package:
 * Node would resolve it to its `dist/`, which a production build does not have (the second hotfix of
 * ACA-2850). `entries` is [{ specifier, line }]; `label` names the file for the message.
 */
export function scanWorkspaceRuntimeImports(root, entries, label) {
  const packages = workspacePackages(root);
  const out = [];
  for (const { specifier, line } of entries) {
    const name = packageNameOf(specifier);
    if (!isWorkspaceName(name, packages)) continue;
    out.push({
      rule: "bundle-workspace-import",
      path: label,
      line: line ?? null,
      message: `${label} imports ${specifier} at runtime: a workspace package left external resolves to its dist/, which the production image does not contain.`,
      fix:
        "Map it in the importing package's tsconfig `paths` so the bundler inlines its source " +
        "(packages/figentra/db/tsconfig.json shows the shape), or stop importing it from the backend.",
    });
  }
  return out;
}

/** A list of external packages: a JSON array of names, or one name per line (`#` starts a comment). */
export function externalsFrom(text) {
  try {
    const json = JSON.parse(text);
    if (Array.isArray(json)) return json.filter((n) => typeof n === "string");
  } catch {
    // not JSON: fall through to lines
  }
  return text
    .split("\n")
    .map((l) => l.replace(/#.*$/, "").trim())
    .filter(Boolean);
}
