// HeroUI Pro CSS for the components the console uses, and only those (27 Nov 2026).
//
// `@heroui-pro/react/css` is one compiled sheet with every Pro component's styles (67 files' worth),
// whether a screen ever draws the component or not, and it rides in the first-load stylesheet. The
// console loads a subset instead:
//
//   1. The LIST (`src/build/heroui-pro-css.json`, generated, checked in): which Pro components' CSS the
//      console loads, and why. `scripts/heroui-pro-css.mjs` writes it from what the console imports:
//      every `@heroui-pro/react/<component>` import in apps/academorix/console/src and in the workspace packages
//      the console depends on (transitively), the Pro components those import in turn (Pro's own
//      `../<component>/` imports, recorded per version in the list's `graph`), the Pro BEM classes a
//      .tsx / .jsx file names directly (`kpi__value`), and every Pro CSS file that patches a HeroUI part rather
//      than styling a Pro component (`table.css`). `--check` (in the console lint chain) and the build
//      fail when the list is not what the sources need: a new component can't lose its styles silently.
//   2. The SUBSET (built, never checked in: Pro's CSS is licensed): the plugin below filters Pro's own
//      compiled sheet (dist/css/index.css) to the listed components and points `@heroui-pro/react/css`
//      at the result (node_modules/.cache), so src/styles/styles.css keeps its import line unchanged.
//
// Why filter the compiled sheet rather than import Pro's per-component files (css/components/*.css):
// each of those is compiled on its own, so each repeats its `@layer properties` fallbacks, `@property`
// registrations and keyframes, and carries its rules UNLAYERED, where the whole sheet puts them in
// `@layer components` (the theming layer's overrides rely on that order). The compiled sheet is
// already that union, deduplicated and layered; the subset keeps its shared base whole (the
// properties fallbacks, the theme layer's chart tokens, every `@property` and the top-level
// keyframes) and drops only the component rules no listed component's file holds.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import type { Plugin } from "vite";

export const PRO_PACKAGE = "@heroui-pro/react";

/** `@heroui-pro/react/<subpath>` imports that are not a component (stylesheets, the manifest). */
const NOT_COMPONENTS = new Set(["css", "themes", "agent-themes", "package.json"]);

/** What a Pro version holds, read from its payload (or the list, which records it per version). */
export type ProPackage = {
  version: string;
  /** Every Pro CSS file (`dist/css/components/<name>.css`), by name, sorted. */
  css: string[];
  /** Each Pro component's own `../<component>/` imports, sorted (the components with JS). */
  graph: Record<string, string[]>;
};

/** The checked-in list (src/build/heroui-pro-css.json). */
export type ProCssList = ProPackage & {
  /** The CSS files the console loads, each with why (`imported`, `via <component>`, ...). */
  load: Record<string, string>;
};

/** One source file's Pro imports, or a problem the scan can't map to a component. */
export type SourceUse = { file: string; component: string } | { file: string; problem: string };

// ---------------------------------------------------------------------------------------------
// CSS statements

/**
 * A stylesheet's top-level statements (`@layer x{...}`, a rule, `@property ...{...}`, `@import ...;`),
 * each trimmed, comments between them dropped. Strings and comments never count as braces.
 */
export function cssStatements(css: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
      if (depth === 0) start = i;
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < css.length && css[i] !== c) i += css[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        out.push(css.slice(start, i + 1).trim());
        start = i + 1;
      }
    } else if (c === ";" && depth === 0) {
      out.push(css.slice(start, i + 1).trim());
      start = i + 1;
    }
    i++;
  }
  const rest = css.slice(start).trim();
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

const prelude = (s: string) => (s.includes("{") ? s.slice(0, s.indexOf("{")).trim() : s);
const blockBody = (s: string) => s.slice(s.indexOf("{") + 1, s.lastIndexOf("}"));
const isLayer = (s: string, name?: string) =>
  name ? prelude(s) === `@layer ${name}` : /^@layer\s/.test(prelude(s));

/**
 * Pro's compiled sheet filtered to `load` (component CSS file names). `componentCss` is every Pro
 * component file's text by name. A rule of the sheet's `@layer components` stays when a loaded
 * file holds it (or when no file does: nothing unowned is dropped); every other statement (the
 * properties fallbacks, the theme layer, `@property`, top-level keyframes) stays as it is. Throws when
 * a loaded file holds a component rule the sheet lacks: the subset would lose it.
 */
export function proCssSubset(
  sheet: string,
  componentCss: Map<string, string>,
  load: Iterable<string>,
): { css: string; kept: number; dropped: number; unowned: number } {
  const loaded = new Set(load);
  const owners = new Map<string, Set<string>>();
  for (const [name, text] of componentCss)
    for (const statement of cssStatements(text)) {
      // A file's own `@layer properties` fallback is part of the sheet's merged one (kept whole).
      if (isLayer(statement)) continue;
      const set = owners.get(statement) ?? new Set<string>();
      set.add(name);
      owners.set(statement, set);
    }
  let kept = 0;
  let dropped = 0;
  let unowned = 0;
  // Every statement of the sheet, its component rules included, for the check below.
  const inSheet = new Set<string>();
  const out: string[] = [];
  const banner = /^\s*(\/\*![\s\S]*?\*\/)/.exec(sheet)?.[1];
  if (banner) out.push(banner);
  for (const statement of cssStatements(sheet)) {
    if (!isLayer(statement, "components")) {
      inSheet.add(statement);
      out.push(statement);
      continue;
    }
    const rules = cssStatements(blockBody(statement)).filter((rule) => {
      inSheet.add(rule);
      const by = owners.get(rule);
      if (!by) unowned++;
      const keep = !by || [...by].some((name) => loaded.has(name));
      if (keep) kept++;
      else dropped++;
      return keep;
    });
    out.push(`@layer components{${rules.join("")}}`);
  }
  for (const name of loaded) {
    const text = componentCss.get(name);
    if (text === undefined) throw new Error(`HeroUI Pro has no CSS file ${name}.css`);
    for (const statement of cssStatements(text))
      if (!isLayer(statement) && !inSheet.has(statement))
        throw new Error(
          `${name}.css holds a rule Pro's compiled sheet lacks; the subset would drop it: ${statement.slice(0, 120)}`,
        );
  }
  return { css: `${out.join("\n")}\n`, kept, dropped, unowned };
}

// ---------------------------------------------------------------------------------------------
// The Pro package

/** The installed Pro package folder (pnpm's store copy) as the console resolves it. */
export function proPackageDir(consoleDir: string): string {
  return realpathSync(join(consoleDir, "node_modules", PRO_PACKAGE));
}

/** The installed Pro version (the payload's or the stub's package.json: both carry it). */
export function installedProVersion(consoleDir: string): string {
  return JSON.parse(readFileSync(join(proPackageDir(consoleDir), "package.json"), "utf8")).version;
}

/** True when the licensed payload is installed (the stub holds only its installer). */
export function hasProPayload(consoleDir: string): boolean {
  return existsSync(join(proPackageDir(consoleDir), "dist", "css", "index.css"));
}

/** Pro's own `../<component>/` imports in one component's JS files. */
export function componentImports(sources: string[]): string[] {
  const deps = new Set<string>();
  for (const src of sources)
    for (const m of src.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']\.\.\/([a-z0-9-]+)\//g))
      deps.add(m[1]!);
  return [...deps].sort();
}

/** What the installed payload holds: CSS files and each component's imports of other components. */
export function readProPackage(consoleDir: string): ProPackage {
  const dir = proPackageDir(consoleDir);
  const dist = join(dir, "dist");
  if (!hasProPayload(consoleDir))
    throw new Error(
      `${PRO_PACKAGE} has no payload in ${dir} (run its installer: packages/academorix/cli/src/core/scripts/deploy/heroui-pro-install.script.mjs)`,
    );
  const css = readdirSync(join(dist, "css", "components"))
    .filter((f) => f.endsWith(".css") && f !== "index.css")
    .map((f) => f.slice(0, -4))
    .sort();
  const graph: Record<string, string[]> = {};
  const components = join(dist, "components");
  for (const entry of readdirSync(components, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isDirectory()) continue;
    const files = readdirSync(join(components, entry.name)).filter((f) => f.endsWith(".js"));
    const deps = componentImports(
      files.map((f) => readFileSync(join(components, entry.name, f), "utf8")),
    ).filter((d) => d !== entry.name);
    graph[entry.name] = deps;
  }
  return { version: installedProVersion(consoleDir), css, graph };
}

/** Every Pro component file's CSS by name (payload only). */
export function readComponentCss(consoleDir: string, names: string[]): Map<string, string> {
  const dir = join(proPackageDir(consoleDir), "dist", "css", "components");
  return new Map(names.map((n) => [n, readFileSync(join(dir, `${n}.css`), "utf8")]));
}

// ---------------------------------------------------------------------------------------------
// The console's sources

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const SKIP_DIRS = new Set(["node_modules", "dist", "build-output", ".turbo", "coverage", ".cache"]);

/**
 * The folders whose code the console ships: its own src/ and every workspace package it depends on,
 * transitively (a dependency whose installed link leaves node_modules is a workspace package).
 */
export function sourceRoots(consoleDir: string): string[] {
  const roots = [join(consoleDir, "src")];
  const seen = new Set<string>([realpathSync(consoleDir)]);
  const visit = (pkgDir: string) => {
    const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
    for (const [name, spec] of Object.entries(deps).sort()) {
      if (!String(spec).startsWith("workspace:")) continue;
      const link = join(pkgDir, "node_modules", name);
      if (!existsSync(link)) continue;
      const real = realpathSync(link);
      if (seen.has(real) || real.split(sep).includes("node_modules")) continue;
      seen.add(real);
      roots.push(real);
      visit(real);
    }
  };
  visit(consoleDir);
  return roots;
}

/** Every source file under `roots` (node_modules, dist and caches left out), sorted. */
export function sourceFiles(roots: string[]): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) walk(join(dir, entry.name));
      } else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts"))
        out.push(join(dir, entry.name));
    }
  };
  for (const root of roots) if (existsSync(root)) walk(root);
  return out.sort();
}

const PRO_IMPORT =
  /\b(import|export)(\s+type\b)?[^;'"`]*?\bfrom\s*["']@heroui-pro\/react(?:\/([\w.-]+))?["']|\bimport\s*\(\s*["']@heroui-pro\/react(?:\/([\w.-]+))?["']\s*\)|\bimport\s*["']@heroui-pro\/react(?:\/([\w.-]+))?["']|\brequire\s*\(\s*["']@heroui-pro\/react(?:\/([\w.-]+))?["']\s*\)/g;

/**
 * One file's Pro components: every `@heroui-pro/react/<component>` import, re-export, dynamic import
 * or require (type-only imports ship no CSS and are left out). The package root is a problem: which
 * component a root import names needs the payload's export map, and the console imports subpaths.
 * `components` names the Pro components (a subpath that is none of them is a problem).
 */
export function proImports(file: string, src: string, components: Set<string>): SourceUse[] {
  const uses: SourceUse[] = [];
  for (const m of src.matchAll(PRO_IMPORT)) {
    if (m[2]) continue; // import type / export type
    const sub = m[3] ?? m[4] ?? m[5] ?? m[6];
    if (sub === undefined) {
      uses.push({
        file,
        problem: `imports "${PRO_PACKAGE}" (the package root): import the component's own subpath, "${PRO_PACKAGE}/<component>"`,
      });
      continue;
    }
    if (NOT_COMPONENTS.has(sub)) continue;
    if (!components.has(sub)) {
      uses.push({
        file,
        problem: `imports "${PRO_PACKAGE}/${sub}", which is no Pro component of this version`,
      });
      continue;
    }
    uses.push({ file, component: sub });
  }
  return uses;
}

/** Pro BEM classes (`kpi__value`, `sheet--open`) a source names, for the components in `blocks`. */
export function proClassNames(src: string, blocks: string[]): string[] {
  const found = new Set<string>();
  for (const block of blocks) {
    const re = new RegExp(`(?<![\\w-])${block.replace(/-/g, "\\-")}(?:__|--)[a-z0-9]`);
    if (re.test(src)) found.add(block);
  }
  return [...found].sort();
}

/** The list the sources need: which CSS files load and why, for one Pro version. */
export function computeList(
  pro: ProPackage,
  files: { file: string; src: string }[],
): { list: ProCssList; problems: string[] } {
  const components = new Set(Object.keys(pro.graph));
  const cssSet = new Set(pro.css);
  const problems: string[] = [];
  const why = new Map<string, string>();
  const direct = new Map<string, string[]>();
  for (const { file, src } of files) {
    for (const use of proImports(file, src, components)) {
      if ("problem" in use) problems.push(`${use.file}: ${use.problem}`);
      else direct.set(use.component, [...(direct.get(use.component) ?? []), use.file]);
    }
  }
  for (const name of [...direct.keys()].sort()) why.set(name, "imported");
  // Pro's own imports: a loaded component's parts (KPI draws an area chart, a number value...).
  const queue = [...why.keys()];
  while (queue.length) {
    const name = queue.shift()!;
    for (const dep of pro.graph[name] ?? [])
      if (!why.has(dep)) {
        why.set(dep, `via ${name}`);
        queue.push(dep);
      }
  }
  // A Pro CSS file with no Pro component (table.css patches HeroUI's Table): always loads.
  for (const name of pro.css)
    if (!components.has(name) && !why.has(name))
      why.set(name, "patches a HeroUI part (no Pro component)");
  // A Pro class a component file names in its markup (`className="kpi__value"`) without importing
  // the component: that component's CSS loads. Only .tsx / .jsx files draw; the theming package's
  // build and tests name every Pro class as selectors, which draws nothing.
  const blocks = pro.css.filter((n) => !why.has(n));
  for (const { file, src } of files)
    if (/\.[jt]sx$/.test(file))
      for (const block of proClassNames(src, blocks))
        if (!why.has(block)) why.set(block, `class name in ${file}`);
  const load: Record<string, string> = {};
  for (const name of [...why.keys()].sort()) {
    if (cssSet.has(name)) load[name] = why.get(name)!;
  }
  return { list: { version: pro.version, css: pro.css, graph: pro.graph, load }, problems };
}

/** Why `recorded` is not the list the sources need (empty when it is). */
export function listProblems(recorded: ProCssList | null, needed: ProCssList): string[] {
  if (!recorded) return ["no list: run `pnpm --filter @academorix/console heroui-pro-css`"];
  const problems: string[] = [];
  if (recorded.version !== needed.version)
    problems.push(`the list is for HeroUI Pro ${recorded.version}, ${needed.version} is installed`);
  for (const name of Object.keys(needed.load))
    if (!(name in recorded.load))
      problems.push(
        `${name}.css is missing from the list (${needed.load[name]}): its styles would not load`,
      );
  for (const name of Object.keys(recorded.load))
    if (!(name in needed.load)) problems.push(`${name}.css is listed but nothing uses it any more`);
  for (const name of Object.keys(needed.load))
    if (name in recorded.load && recorded.load[name] !== needed.load[name])
      problems.push(
        `${name}.css: the list says "${recorded.load[name]}", the sources say "${needed.load[name]}"`,
      );
  if (JSON.stringify(recorded.css) !== JSON.stringify(needed.css))
    problems.push("the list's Pro CSS files are not the installed version's");
  if (JSON.stringify(recorded.graph) !== JSON.stringify(needed.graph))
    problems.push("the list's component graph is not the installed version's");
  return problems;
}

/** The sources' list and its problems. Uses the payload when installed, else the list's record of the same version. */
export function neededList(
  consoleDir: string,
  repoRoot: string,
  recorded: ProCssList | null,
): { list: ProCssList | null; problems: string[]; fromPayload: boolean } {
  const fromPayload = hasProPayload(consoleDir);
  let pro: ProPackage;
  if (fromPayload) pro = readProPackage(consoleDir);
  else {
    const version = installedProVersion(consoleDir);
    // Without the licensed payload, the list's own record of this exact version stands in for it.
    if (!recorded || recorded.version !== version)
      return {
        list: null,
        fromPayload,
        problems: [
          `the list is for HeroUI Pro ${recorded?.version ?? "(none)"}, ${version} is installed: regenerate it with the payload installed`,
        ],
      };
    pro = { version, css: recorded.css, graph: recorded.graph };
  }
  const files = sourceFiles(sourceRoots(consoleDir)).map((file) => ({
    file: relative(repoRoot, file),
    src: readFileSync(file, "utf8"),
  }));
  const { list, problems } = computeList(pro, files);
  return { list, problems, fromPayload };
}

export function readList(file: string): ProCssList | null {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as ProCssList) : null;
}

// ---------------------------------------------------------------------------------------------
// The build

/**
 * `@heroui-pro/react/css` resolves to the subset of the listed components (written to `outFile`
 * before Tailwind reads styles.css). Fails the build when the list is not what the sources need, or
 * the subset would drop a listed component's rule.
 */
export function heroUiProCss(options: {
  consoleDir: string;
  repoRoot: string;
  listFile: string;
  outFile: string;
}): Plugin {
  return {
    name: "academorix:heroui-pro-css",
    enforce: "pre",
    config() {
      const { consoleDir, repoRoot, listFile, outFile } = options;
      const recorded = readList(listFile);
      const { list, problems } = neededList(consoleDir, repoRoot, recorded);
      const all = [...problems, ...(list ? listProblems(recorded, list) : [])];
      if (all.length || !recorded)
        throw new Error(
          `HeroUI Pro CSS list (${relative(repoRoot, listFile)}) is out of date; run \`pnpm --filter @academorix/console heroui-pro-css\`:\n  - ${all.join("\n  - ")}`,
        );
      const dir = join(proPackageDir(consoleDir), "dist", "css");
      const sheet = readFileSync(join(dir, "index.css"), "utf8");
      const { css } = proCssSubset(
        sheet,
        readComponentCss(consoleDir, recorded.css),
        Object.keys(recorded.load),
      );
      mkdirSync(dirname(outFile), { recursive: true });
      writeFileSync(outFile, css);
      return {
        resolve: { alias: [{ find: /^@heroui-pro\/react\/css$/, replacement: outFile }] },
      };
    },
  };
}
