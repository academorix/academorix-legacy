// Which catalogue keys does only lazy code read? (bundle budget, ACA-1974)
//
// The language catalogues sit in the first page's chunk. A key that no eager module reads can ride
// with the lazy route that does. A whole `console.<namespace>.` split is unsafe (a namespace is read
// from many folders), so this works per KEY: it walks the static import graph from the entry
// (eager) and from every `import()` target in the router (lazy), collects the `console.*` string
// literals of each file, and reports the keys that are read by lazy files only.
//
// A literal that ends in `.` or sits before `${` in a template is a PREFIX: it covers every key that
// starts with it (conservative: a prefix read by an eager file keeps all its keys eager). Package
// files named in `ALWAYS_EAGER` (the generated settings and guide manifests) count as eager.
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const EXT = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const STATIC =
  /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']/g;
const DYNAMIC = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const LITERAL = /["'`](console\.[A-Za-z0-9_.]*)(\$\{)?/g;

export const ALWAYS_EAGER = [
  "packages/academorix/api/src/core/generated/settings.ts",
  "packages/academorix/domain/src/core/onboarding/guide-anchors.ts",
  "packages/academorix/domain/src/core/generated/guide-manifest.ts",
  "packages/academorix/domain/src/core/walkthroughs/model.ts",
];

/** `@/x` and relative specifiers inside the console's `src`; anything else is not followed. */
export function resolveSpecifier(spec: string, from: string, srcDir: string): string | null {
  const base = spec.startsWith("@/")
    ? join(srcDir, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null;
  if (/\.(tsx?|json|css)$/.test(base)) return existsSync(base) ? base : null;
  for (const e of EXT) {
    const p = base + e;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

export type FileFacts = {
  statics: string[];
  dynamics: string[];
  exact: string[];
  prefixes: string[];
};

/** What one source file imports and which key literals it holds. */
export function factsOf(source: string): FileFacts {
  const statics: string[] = [];
  const dynamics: string[] = [];
  const exact = new Set<string>();
  const prefixes = new Set<string>();
  for (const m of source.matchAll(STATIC)) statics.push((m[1] ?? m[2])!);
  for (const m of source.matchAll(DYNAMIC)) dynamics.push(m[1]!);
  for (const m of source.matchAll(LITERAL)) {
    const lit = m[1]!;
    if (m[2] || lit.endsWith(".")) {
      if (lit.split(".").length > 2) prefixes.add(lit); // a bare "console." is a host name, not a key
    } else exact.add(lit);
  }
  return { statics, dynamics, exact: [...exact], prefixes: [...prefixes] };
}

export type Graph = { files: Set<string>; keys: { exact: Set<string>; prefixes: Set<string> } };

/** Every file reachable from `entries` by static imports (dynamic ones start their own graph). */
export function walk(
  entries: string[],
  srcDir: string,
  read: (p: string) => FileFacts = (p) => factsOf(readFileSync(p, "utf8")),
  stop: Set<string> = new Set(),
): Graph {
  const files = new Set<string>();
  const keys = { exact: new Set<string>(), prefixes: new Set<string>() };
  const queue = [...entries];
  while (queue.length) {
    const f = queue.pop()!;
    if (files.has(f) || stop.has(f)) continue;
    files.add(f);
    if (!/\.tsx?$/.test(f)) continue;
    const facts = read(f);
    for (const k of facts.exact) keys.exact.add(k);
    for (const p of facts.prefixes) keys.prefixes.add(p);
    for (const s of facts.statics) {
      const r = resolveSpecifier(s, f, srcDir);
      if (r) queue.push(r);
    }
  }
  return { files, keys };
}

/** Every `import()` target in the project's `src` that the eager graph does not already hold. */
export function dynamicTargets(files: Iterable<string>, srcDir: string): string[] {
  const out = new Set<string>();
  for (const f of files) {
    if (!/\.tsx?$/.test(f)) continue;
    for (const d of factsOf(readFileSync(f, "utf8")).dynamics) {
      const r = resolveSpecifier(d, f, srcDir);
      if (r) out.add(r);
    }
  }
  return [...out];
}

const covers = (g: Graph["keys"], key: string) =>
  g.exact.has(key) || [...g.prefixes].some((p) => key.startsWith(p));

export type KeyReport = {
  total: number;
  eager: string[];
  lazyOnly: string[];
  unread: string[];
  /** lazy-only keys by the number of lazy entries that read them */
  byEntries: Record<string, number>;
};

/**
 * Splits `catalogKeys` (the `console.` ones) into eager (read by the eager graph), lazy-only (read
 * by at least one lazy graph and no eager file) and unread (no literal anywhere: kept eager).
 */
export function classify(catalogKeys: string[], eager: Graph, lazy: Map<string, Graph>): KeyReport {
  const eagerKeys: string[] = [];
  const lazyOnly: string[] = [];
  const unread: string[] = [];
  const byEntries: Record<string, number> = {};
  for (const key of catalogKeys) {
    if (covers(eager.keys, key)) {
      eagerKeys.push(key);
      continue;
    }
    const readers = [...lazy.values()].filter((g) => covers(g.keys, key)).length;
    if (readers === 0) {
      unread.push(key);
      continue;
    }
    lazyOnly.push(key);
    const bucket = readers >= 5 ? "5+" : String(readers);
    byEntries[bucket] = (byEntries[bucket] ?? 0) + 1;
  }
  return { total: catalogKeys.length, eager: eagerKeys, lazyOnly, unread, byEntries };
}

/** Gzip size in bytes of the catalogue JSON holding only `keys`. */
export function gzipBytes(catalog: Record<string, string>, keys: string[]): number {
  const subset = Object.fromEntries(keys.filter((k) => k in catalog).map((k) => [k, catalog[k]]));
  return gzipSync(JSON.stringify(subset)).length;
}

export function scan(root: string) {
  const srcDir = join(root, "apps/academorix/console/src");
  const catalog: Record<string, string> = JSON.parse(
    readFileSync(join(root, "packages/figentra/i18n/assets/lang/en.json"), "utf8"),
  );
  const catalogKeys = Object.keys(catalog).filter((k) => k.startsWith("console."));

  const eagerFacts = ALWAYS_EAGER.map((p) => join(root, p)).filter((p) => existsSync(p));
  const eager = walk([join(srcDir, "main.tsx"), ...eagerFacts], srcDir);
  const lazyEntries = dynamicTargets(eager.files, srcDir).filter((f) => !eager.files.has(f));
  const lazy = new Map<string, Graph>();
  const queue = [...lazyEntries];
  while (queue.length) {
    const entry = queue.pop()!;
    if (lazy.has(entry) || eager.files.has(entry)) continue;
    const g = walk([entry], srcDir, undefined, eager.files);
    lazy.set(entry, g);
    for (const t of dynamicTargets(g.files, srcDir)) if (!lazy.has(t)) queue.push(t);
  }
  const report = classify(catalogKeys, eager, lazy);
  return {
    report,
    eagerFiles: eager.files.size,
    lazyEntries: lazy.size,
    lazyOnlyGzip: gzipBytes(catalog, report.lazyOnly),
    allGzip: gzipBytes(catalog, catalogKeys),
  };
}

if (process.argv[1]?.endsWith("catalog-lazy-keys.ts")) {
  const r = scan(resolve(process.argv[2] ?? process.cwd()));
  const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`;
  process.stdout.write(
    [
      `eager files ${r.eagerFiles}, lazy entries ${r.lazyEntries}`,
      `console keys ${r.report.total}: eager ${r.report.eager.length}, lazy-only ${r.report.lazyOnly.length}, unread ${r.report.unread.length}`,
      `lazy-only by number of lazy entries that read them ${JSON.stringify(r.report.byEntries)}`,
      `en gzip: all console keys ${kib(r.allGzip)}, lazy-only ${kib(r.lazyOnlyGzip)}`,
      "",
    ].join("\n"),
  );
}
