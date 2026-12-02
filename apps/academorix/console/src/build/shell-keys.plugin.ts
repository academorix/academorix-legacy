// Which catalogue keys does console code read, file by file? (27 Nov 2026)
//
// A static scan of the console's sources for the string namespaces (src/build/catalog-namespaces.plugin.ts):
// it follows the static import graph through the console's own files AND the workspace packages
// they import (`@academorix/*`, by their `academorix-source` export), and collects every string
// literal that names a catalogue key, or a key prefix (a literal ending in `.`, or the head of a
// template before `${`). `import()` targets are entries of their own: they load later, with their
// namespaces. `shellReach` is the shell's part: the graph of SHELL_ENTRIES (src/build/shell-strings.plugin.ts).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { SHELL_ENTRIES } from "./shell-strings.plugin.ts";

const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const STATIC =
  /(?:^|\n|;)\s*(?:import|export)\s(?!\s*type\s)[^;]*?\sfrom\s*["']([^"']+)["']|(?:^|\n|;)\s*import\s*["']([^"']+)["']/g;
// A key-like literal: a lower-case first segment, at least one dot. `(?=quote|${)` closes it.
const LITERAL = /(["'`])([a-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*)+)(?=\1|\$\{)(\$\{)?/g;

export type KeyRefs = { exact: Set<string>; prefixes: Set<string> };

/** The key literals of one source text (prefixes: `a.b.` or the head of `a.b.${x}`). */
export function keyLiterals(source: string): KeyRefs {
  const exact = new Set<string>();
  const prefixes = new Set<string>();
  for (const m of source.matchAll(LITERAL)) {
    const lit = m[2]!;
    if (m[3] || lit.endsWith(".")) prefixes.add(lit);
    else exact.add(lit);
  }
  return { exact, prefixes };
}

const DYNAMIC = /\bimport\(\s*["']([^"']+)["']\s*\)/g;

/** The `import("…")` specifiers of one source text (a literal specifier only). */
export function dynamicImports(source: string): string[] {
  return [...source.matchAll(DYNAMIC)].map((m) => m[1]!);
}

/** The static import specifiers of one source text (`import type` / `export type` skipped). */
export function staticImports(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(STATIC)) out.push((m[1] ?? m[2])!);
  return out;
}

type Exports = string | { [condition: string]: Exports } | null;

/** The workspace packages by name: their folder and `exports` map. */
export function workspacePackages(root: string): Map<string, { dir: string; exports: Exports }> {
  const out = new Map<string, { dir: string; exports: Exports }>();
  const base = join(root, "packages");
  for (const scope of readdirSync(base)) {
    const scopeDir = join(base, scope);
    if (!statSync(scopeDir).isDirectory()) continue;
    for (const name of readdirSync(scopeDir)) {
      const file = join(scopeDir, name, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: string; exports?: Exports };
      if (pkg.name) out.set(pkg.name, { dir: join(scopeDir, name), exports: pkg.exports ?? null });
    }
  }
  return out;
}

const pick = (entry: Exports): string | null => {
  if (typeof entry === "string") return entry;
  if (!entry) return null;
  for (const c of ["academorix-source", "browser", "import", "default"])
    if (c in entry) {
      const v = pick(entry[c]!);
      if (v) return v;
    }
  return null;
};

function withExtension(base: string): string | null {
  if (/\.(tsx?|json|css|svg|png)$/.test(base)) return existsSync(base) ? base : null;
  // ESM TypeScript imports name the emitted `.js`.
  if (base.endsWith(".js")) {
    for (const e of [".ts", ".tsx"]) {
      const p = base.slice(0, -3) + e;
      if (existsSync(p)) return p;
    }
  }
  for (const e of EXTENSIONS) {
    const p = base + e;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

/** A specifier as a source file: `@/x`, relative, or a workspace package's source export. */
export function resolveImport(
  spec: string,
  from: string,
  srcDir: string,
  packages: ReturnType<typeof workspacePackages>,
): string | null {
  if (spec.startsWith("@/")) return withExtension(join(srcDir, spec.slice(2)));
  if (spec.startsWith(".")) return withExtension(resolve(dirname(from), spec));
  const m = /^(@[^/]+\/[^/]+|[^@/][^/]*)(\/.*)?$/.exec(spec);
  const pkg = m && packages.get(m[1]!);
  if (!pkg) return null;
  const sub = m![2] ? `.${m![2]}` : ".";
  const exp = pkg.exports;
  const target =
    exp && typeof exp === "object" && !Array.isArray(exp) && sub in exp
      ? pick(exp[sub]!)
      : sub === "." && typeof exp === "string"
        ? exp
        : null;
  return target ? withExtension(join(pkg.dir, target)) : null;
}

/** What a scan of part of the static import graph found. */
export interface GraphScan {
  files: Set<string>;
  refs: KeyRefs;
  /** The `import()` targets of the files scanned (resolved; entries of their own). */
  lazy: Set<string>;
}

/** A source file's text, once per scan (an empty text for anything but a script). */
export type SourceReader = (file: string) => string;

export function sourceReader(): SourceReader {
  const cache = new Map<string, string>();
  return (file) => {
    let text = cache.get(file);
    if (text === undefined) {
      text =
        /\.(tsx?|m?js)$/.test(file) && !/[\\/]node_modules[\\/]/.test(file)
          ? readFileSync(file, "utf8")
          : "";
      cache.set(file, text);
    }
    return text;
  };
}

/** How specifiers resolve to source files under `root` (the console's `@/`, packages' sources). */
export function resolverFor(root: string): (spec: string, from: string) => string | null {
  const srcDir = join(root, "apps", "academorix", "console", "src");
  const packages = workspacePackages(root);
  return (spec, from) => resolveImport(spec, from, srcDir, packages);
}

/**
 * Every file reachable from `roots` by static imports, without entering `stop`, with the key
 * literals the files hold and the `import()` targets they name.
 */
export function scanGraph(
  roots: Iterable<string>,
  resolveSpec: (spec: string, from: string) => string | null,
  read: SourceReader,
  stop?: ReadonlySet<string>,
): GraphScan {
  const files = new Set<string>();
  const refs: KeyRefs = { exact: new Set(), prefixes: new Set() };
  const lazy = new Set<string>();
  const queue = [...roots];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file) || stop?.has(file)) continue;
    files.add(file);
    const source = read(file);
    if (!source) continue;
    const lits = keyLiterals(source);
    for (const k of lits.exact) refs.exact.add(k);
    for (const p of lits.prefixes) refs.prefixes.add(p);
    for (const spec of staticImports(source)) {
      const next = resolveSpec(spec, file);
      if (next) queue.push(next);
    }
    for (const spec of dynamicImports(source)) {
      const next = resolveSpec(spec, file);
      if (next) lazy.add(next);
    }
  }
  return { files, refs, lazy };
}

/** Every source file the shell reaches by static imports, and the key literals they hold. */
export function shellReach(root: string, read: SourceReader = sourceReader()): GraphScan {
  return scanGraph(
    SHELL_ENTRIES.map((e) => join(root, e)),
    resolverFor(root),
    read,
  );
}

/**
 * The catalogue keys `refs` names: a literal that is a key, and every key under a prefix literal.
 * Literals that name no key (CSS classes, file names, hosts) drop out here.
 */
export function referencedKeys(refs: KeyRefs, keys: readonly string[]): Set<string> {
  const out = new Set<string>();
  const prefixes = [...refs.prefixes].filter((p) => p.split(".").filter(Boolean).length >= 2);
  for (const k of keys) {
    if (refs.exact.has(k) || prefixes.some((p) => k.startsWith(p))) out.add(k);
  }
  return out;
}
