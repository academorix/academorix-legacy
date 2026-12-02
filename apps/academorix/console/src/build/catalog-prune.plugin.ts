// The console's share of the shared i18n catalogues (row 12.35 / bundle budget, row 3.8).
//
// en / ar / ru hold every app's strings. The mobile app's (`mobile.*`) and the operator app's
// (`ops.*`) are ~20% of each file and the console reads only a few of them, so the build keeps a
// foreign key only when console code can reach it: a literal `mobile.x.y` anywhere in the
// sources keeps that key and its children; a template `mobile.x.${…}` keeps every key under the
// prefix. Everything else in the catalogue is untouched.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const FOREIGN_PREFIXES = ["mobile.", "ops."];

// A key-like literal: the prefix and at least one segment (prose like "on mobile." is no key).
const LITERAL = /\b(?:mobile|ops)\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.?/g;
// A key built from the bare prefix (`mobile.${x}`) could be any key under it.
const BARE_TEMPLATE = /\b(mobile|ops)\.\$\{/g;

/** What console sources can reach: exact keys / parents, and template prefixes. */
export interface Reach {
  keys: Set<string>;
  prefixes: string[];
}

export function reachableForeign(sources: readonly string[]): Reach {
  const keys = new Set<string>();
  const prefixes = new Set<string>();
  for (const src of sources) {
    for (const m of src.matchAll(BARE_TEMPLATE)) prefixes.add(`${m[1]}.`);
    for (const m of src.matchAll(LITERAL)) {
      const raw = m[0];
      if (src[m.index! + raw.length] === "$") prefixes.add(raw);
      else keys.add(raw.replace(/\.+$/, ""));
    }
  }
  return { keys, prefixes: [...prefixes] };
}

/** The catalogue without the foreign keys the console can't reach. */
export function pruneCatalog(
  catalog: Record<string, string>,
  reach: Reach,
): Record<string, string> {
  const keep = (k: string) =>
    !FOREIGN_PREFIXES.some((p) => k.startsWith(p)) ||
    reach.prefixes.some((p) => k.startsWith(p)) ||
    reach.keys.has(k) ||
    [...k.matchAll(/\./g)].some((d) => reach.keys.has(k.slice(0, d.index!)));
  return Object.fromEntries(Object.entries(catalog).filter(([k]) => keep(k)));
}

/**
 * A translation without the messages that are word for word the English one (product names,
 * placeholders, "SMS"): the translator falls back to English per key (`translator.ts`), so the
 * console shows the same text and the lazily loaded ar / ru files are smaller.
 */
export function dropSameAsSource(
  catalog: Record<string, string>,
  source: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(Object.entries(catalog).filter(([k, v]) => source[k] !== v));
}

/**
 * Every .ts / .tsx / .js / .mjs source under `dirs` (node_modules, locales and tests skipped), and
 * nothing under `skip`: the build's own plugins talk ABOUT keys (their comments and regexes spell
 * `mobile.${x}`), and read as sources they kept every mobile string in every catalogue. They sat
 * outside `src` until the 30 Nov structure pass moved them in (ACA-3042: +104 KiB gzip of English).
 */
export function readSources(dirs: readonly string[], skip: readonly string[] = []): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "locales" || name === "dist") continue;
      const p = join(dir, name);
      if (skip.includes(p)) continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|m?js)$/.test(name) && !/\.test\./.test(name))
        out.push(readFileSync(p, "utf8"));
    }
  };
  for (const d of dirs) walk(d);
  return out;
}

/**
 * Namespaces the console loads on demand instead of with the first page (bundle budget, row 57):
 * the in-product help copy (`help.*`: page drawers, field help, related links) and the
 * walkthrough stories (`story.*`). Each ships as a chunk per language, `virtual:console-i18n/<ns>-<locale>`,
 * which `useDeferredCatalog(ns)` in `src/components/i18n/i18n.tsx` loads.
 */
export const DEFERRED_NAMESPACES = { help: "help.", story: "story." } as const;
export type DeferredNamespace = keyof typeof DEFERRED_NAMESPACES;

/** The catalogue without the deferred namespaces' keys (what the entry carries). */
export function withoutDeferred(catalog: Record<string, string>): Record<string, string> {
  const prefixes = Object.values(DEFERRED_NAMESPACES);
  return Object.fromEntries(
    Object.entries(catalog).filter(([k]) => !prefixes.some((p) => k.startsWith(p))),
  );
}

/** Only the keys of one deferred namespace. */
export function onlyDeferred(
  catalog: Record<string, string>,
  ns: DeferredNamespace,
): Record<string, string> {
  const prefix = DEFERRED_NAMESPACES[ns];
  return Object.fromEntries(Object.entries(catalog).filter(([k]) => k.startsWith(prefix)));
}
