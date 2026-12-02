// Catalogues shipped as a trie of their dotted keys (bundle budget, console bundle diet 22c). Shared by the console
// and Oversight builds; moved here from the console's build folder (ACA-3049).
//
// A flat catalogue repeats every key's prefix: `console.settings.billing.title`,
// `console.settings.billing.body` … The keys were about a third of the English catalogue's gzip
// (≈114 KiB of 341.6). The build nests the keys by segment instead (`{ console: { settings: {
// billing: { title, body } } } }`) and the module flattens them back once, when it loads, into the
// same flat object the console always read: the same keys, the same values, so every lookup,
// fallback and plural / ICU message is unchanged. Only the build output changes; dev keeps JSON.
//
// The flattened object's key ORDER is not the source file's: a JS object puts integer-like keys
// first (`overview.1`, `overview.2` …) and the trie groups keys by prefix. A translation laid out
// against English's keys (indexed.ts) must use the order the trie module produces at
// runtime, so callers take it from `trieOrder`, which runs the same flattening in Node.

/** A node of the trie: a leaf string, or more segments. `""` holds the value of a key that is also a prefix. */
export type Trie = { [segment: string]: string | Trie };

export interface TrieCatalog {
  /** The keys made of non-empty segments, nested by segment. */
  trie: Trie;
  /** Keys the trie can't hold unambiguously (an empty segment, or a `__proto__` segment), flat. */
  extra: Record<string, string>;
}

/** The marker for a key that is also another key's prefix (`a.b` next to `a.b.c`). */
const SELF = "";

/** A key the trie holds: non-empty segments, none of them `__proto__` (an object literal would set the prototype). */
const nestable = (key: string) =>
  /^[^.]+(?:\.[^.]+)*$/.test(key) && !key.split(".").includes("__proto__");

const branch = (node: Trie, segment: string): Trie => {
  const current = node[segment];
  if (typeof current === "object") return current;
  // A key that is also a prefix keeps its value under SELF; reassigning keeps its position.
  const next: Trie = current === undefined ? {} : { [SELF]: current };
  node[segment] = next;
  return next;
};

/** The catalogue as a trie (plus the keys it can't nest). Throws on a value that is not a string. */
export function toTrie(catalog: Readonly<Record<string, unknown>>): TrieCatalog {
  const trie: Trie = {};
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(catalog)) {
    if (typeof value !== "string") throw new Error(`catalogue key "${key}" is not a string`);
    if (!nestable(key)) {
      extra[key] = value;
      continue;
    }
    const segments = key.split(".");
    const last = segments.pop() ?? key;
    let node = trie;
    for (const segment of segments) node = branch(node, segment);
    const current = node[last];
    if (typeof current === "object") current[SELF] = value;
    else node[last] = value;
  }
  return { trie, extra };
}

/**
 * The decoder the module runs (plain JS: it is inlined into the bundle as text). `fromTrie` below is
 * its twin in TypeScript; apps/academorix/console/scripts/__tests__/catalog-trie.test.mjs checks the two agree on every catalogue.
 */
const FROM_TRIE =
  '(t, x) => { const o = {}; const walk = (n, p) => { for (const k of Object.keys(n)) { const v = n[k]; if (typeof v === "string") o[k === "" ? p.slice(0, -1) : p + k] = v; else walk(v, p + k + "."); } }; walk(t, ""); return Object.assign(o, x); }';

/** The flat catalogue a trie stands for, keys in the order the module produces them. */
export function fromTrie({ trie, extra }: TrieCatalog): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (node: Trie, prefix: string) => {
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (typeof value === "string") out[key === SELF ? prefix.slice(0, -1) : prefix + key] = value;
      else if (value !== undefined) walk(value, `${prefix}${key}.`);
    }
  };
  walk(trie, "");
  return Object.assign(out, extra);
}

/** The keys of the catalogue in the order its trie module yields them at runtime. */
export function trieOrder(catalog: Readonly<Record<string, string>>): string[] {
  return Object.keys(fromTrie(toTrie(catalog)));
}

/** The catalogue as a module: the trie, flattened once on load. Pure, so an unused import of it is dropped. */
export function trieModule(catalog: Readonly<Record<string, string>>): string {
  const { trie, extra } = toTrie(catalog);
  return `export default /* @__PURE__ */ (${FROM_TRIE})(${JSON.stringify(trie)}, ${JSON.stringify(extra)});`;
}
