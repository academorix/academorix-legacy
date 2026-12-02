/*
 * The build half of the strings split (ACA-3042; shared by the console and Oversight): the pure pieces
 * an app's Vite plugin is made of, with no Vite, Node or DOM dependency. The app decides WHAT goes in
 * the core and in which route namespace (it scans its own sources); this file cuts a catalogue by that
 * answer, names the virtual modules, writes the loaders module the runtime (`./store.ts`) reads, wraps
 * the `import()` of every lazy module that reads route strings so it waits for them, and lists what
 * index.html should modulepreload.
 */

/** The core namespace: what the first screen paints with (English's is preloaded by index.html). */
export const SHELL = "shell";
/** Keys two or more screens read, keys no source names literally, and sections too small for a chunk. */
export const COMMON = "common";

/** The virtual module ids of one app's namespaces: `<prefix><namespace>-<language>`. */
export interface NamespaceIds {
  prefix: string;
  /** The module of the loaders (`NAMESPACES`, `LOADERS`). */
  loadersId: string;
  namespaceId(ns: string, lang: string): string;
  /** The namespace and language of a module id (with or without the `\0`), or null. */
  parseNamespaceId(id: string): { ns: string; lang: string } | null;
}

export function namespaceIds(prefix: string, languages: readonly string[]): NamespaceIds {
  const alt = languages.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}([a-z0-9-]+?)-(${alt})$`);
  return {
    prefix,
    loadersId: `${prefix}loaders`,
    namespaceId: (ns, lang) => `${prefix}${ns}-${lang}`,
    parseNamespaceId: (id) => {
      const m = pattern.exec(id.startsWith("\0") ? id.slice(1) : id);
      return m ? { ns: m[1]!, lang: m[2]! } : null;
    },
  };
}

/** One catalogue cut into namespaces (each in the catalogue's key order). */
export function splitCatalog(
  catalog: Readonly<Record<string, string>>,
  namespaceOf: (key: string) => string,
): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  for (const [k, v] of Object.entries(catalog)) {
    const ns = namespaceOf(k);
    let part = out.get(ns);
    if (!part) out.set(ns, (part = {}));
    part[k] = v;
  }
  return out;
}

/** The loaders module: every namespace of every language, each its own chunk. */
export function loadersModule(
  namespaces: readonly string[],
  languages: readonly string[],
  ids: Pick<NamespaceIds, "namespaceId">,
): string {
  const lines = [
    `export const NAMESPACES = ${JSON.stringify(namespaces)};`,
    "export const LOADERS = {",
  ];
  for (const lang of languages) {
    lines.push(`  ${JSON.stringify(lang)}: {`);
    for (const ns of namespaces)
      lines.push(
        `    ${JSON.stringify(ns)}: () => import(${JSON.stringify(ids.namespaceId(ns, lang))}),`,
      );
    lines.push("  },");
  }
  lines.push("};");
  return lines.join("\n");
}

const IMPORT_CALL = /\bimport\(\s*(["'])([^"']+)\1\s*\)/g;
const RUNTIME_NAME = "__withStrings";

/**
 * `code` (one module's source) with each `import("x")` of an entry that reads route strings
 * wrapped to wait for them, or null when there is none. The runtime import is appended on the last
 * line, so no other line moves.
 */
export function rewriteImports(
  code: string,
  file: string,
  resolve: (spec: string, from: string) => string | null,
  entries: ReadonlyMap<string, readonly string[]>,
  runtime: string,
): string | null {
  let changed = false;
  const out = code.replace(IMPORT_CALL, (call, _q: string, spec: string, at: number) => {
    // A type (`typeof import("x")`) is no load.
    if (/\btypeof\s*$/.test(code.slice(Math.max(0, at - 16), at))) return call;
    const target = resolve(spec, file);
    const namespaces = target ? entries.get(target) : undefined;
    if (!namespaces?.length) return call;
    changed = true;
    return `${RUNTIME_NAME}(${call}, ${JSON.stringify(namespaces)})`;
  });
  if (!changed) return null;
  return `${out}\n;import { withStrings as ${RUNTIME_NAME} } from ${JSON.stringify(runtime)};\n`;
}

/** The part of a Rollup output chunk this reads. */
export interface OutputLike {
  type: string;
  facadeModuleId?: string | null;
  imports?: string[];
}

/** The chunk files of the modules in `wanted`, with their static imports (what to modulepreload). */
export function preloadFiles(
  bundle: Readonly<Record<string, OutputLike>>,
  wanted: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  const stack = Object.entries(bundle)
    .filter(([, c]) => c.type === "chunk" && c.facadeModuleId && wanted.has(c.facadeModuleId))
    .map(([file]) => file);
  while (stack.length) {
    const file = stack.pop()!;
    if (out.includes(file)) continue;
    out.push(file);
    stack.push(...(bundle[file]?.imports ?? []));
  }
  return out.sort();
}
