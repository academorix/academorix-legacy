/**
 * @file fallback-isolation.ts
 * @description ACA-3020 (CTO, 1 Dec 2026): every screen that draws a key listed in
 * `legal-fallback.keys` draws it through the isolating path (`useTn`, `<T>`, `useMarkFallback`), so
 * the approved English a catalogue leaves out is marked `lang="en" dir="ltr"` inside an Urdu or
 * Persian page. The translator itself never adds bidi control characters. A plain `t()` call of a
 * listed key stays only where the text cannot be a node (an accessible name, a toast, a native
 * alert or header, a string-only prop); `fallback-isolation.json` counts those calls per file with
 * their sink and reason. These pure functions find the calls and compare them with that inventory;
 * the tests read the repo with them (`fallback-isolation.test.ts`, and the console and mobile
 * family tests).
 */

/** One file's plain `t()` calls of one listed key, with why each stays a string. */
export interface FallbackIsolationEntry {
  /** Repo-relative path of the source file. */
  file: string;
  /** The listed key. */
  key: string;
  /** How many plain `t()` calls of the key the file makes. */
  calls: number;
  /** Where the string goes: attribute, toast, native-alert, native-header, string-prop, banner-copy, marked-at-render. */
  sinks: string[];
  /** Why it is a string there. */
  why: string;
}

/** `fallback-isolation.json`: the source folders scanned and the plain calls allowed in them. */
export interface FallbackIsolationInventory {
  /** Repo-relative folders whose `.ts` / `.tsx` files (tests excluded) are scanned. */
  scanned: string[];
  plainCalls: FallbackIsolationEntry[];
}

/** The sinks a plain call may go to. */
export const FALLBACK_ISOLATION_SINKS: ReadonlySet<string> = new Set([
  "attribute",
  "toast",
  "native-alert",
  "native-header",
  "string-prop",
  "banner-copy",
  "marked-at-render",
]);

/** A plain translator call with a literal key: `t("key"`, `t(\n  'key'`, never `tn(` or `x.t(`. */
const PLAIN_CALL = /(?<![\w.$])t\(\s*(["'`])([A-Za-z0-9_.-]+)\1/g;

/** A string literal that could be a dotted catalogue key. */
const KEY_LITERAL = /(["'`])([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+)\1/g;

/**
 * The plain `t()` calls of listed keys in one source text.
 *
 * @param source - a `.ts` / `.tsx` file's text.
 * @param listed - the keys `legal-fallback.keys` lists.
 * @returns each call's key and 1-based line, in source order.
 */
export function plainListedCalls(
  source: string,
  listed: ReadonlySet<string>,
): { key: string; line: number }[] {
  const out: { key: string; line: number }[] = [];
  for (const m of source.matchAll(PLAIN_CALL)) {
    const key = m[2] ?? "";
    if (!listed.has(key)) continue;
    out.push({ key, line: source.slice(0, m.index).split("\n").length });
  }
  return out;
}

/**
 * The listed keys a source text names as string literals (a call, a key map, a list of points).
 *
 * @param source - a `.ts` / `.tsx` file's text.
 * @param listed - the keys `legal-fallback.keys` lists.
 * @returns the distinct listed keys, sorted.
 */
export function listedKeyLiterals(source: string, listed: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  for (const m of source.matchAll(KEY_LITERAL)) {
    const key = m[2] ?? "";
    if (listed.has(key)) found.add(key);
  }
  return [...found].sort();
}

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");

/**
 * Reads `fallback-isolation.json`, refusing another shape or an unknown sink.
 *
 * @param json - the parsed file.
 * @returns the inventory.
 */
export function parseFallbackIsolation(json: unknown): FallbackIsolationInventory {
  if (typeof json !== "object" || json === null)
    throw new Error("fallback-isolation.json: not an object");
  const { scanned, plainCalls } = json as { scanned?: unknown; plainCalls?: unknown };
  if (!isStringArray(scanned))
    throw new Error("fallback-isolation.json: scanned must list folders");
  if (!Array.isArray(plainCalls))
    throw new Error("fallback-isolation.json: plainCalls must be a list");
  const entries = plainCalls.map((e: unknown, i): FallbackIsolationEntry => {
    const o = e as Partial<FallbackIsolationEntry>;
    if (
      typeof o?.file !== "string" ||
      typeof o.key !== "string" ||
      typeof o.calls !== "number" ||
      !Number.isInteger(o.calls) ||
      o.calls < 1 ||
      !isStringArray(o.sinks) ||
      o.sinks.length === 0 ||
      typeof o.why !== "string" ||
      o.why.trim() === ""
    )
      throw new Error(
        `fallback-isolation.json: plainCalls[${i}] needs file, key, calls ≥ 1, sinks and why`,
      );
    for (const s of o.sinks)
      if (!FALLBACK_ISOLATION_SINKS.has(s))
        throw new Error(`fallback-isolation.json: plainCalls[${i}] has the unknown sink "${s}"`);
    return { file: o.file, key: o.key, calls: o.calls, sinks: o.sinks, why: o.why };
  });
  return { scanned, plainCalls: entries };
}

/**
 * What differs between the plain calls found and the inventory: a call the inventory does not
 * count (a listed key drawn as plain text: draw it through `useTn` / `<T>`, or list it with its
 * sink when it really is an attribute or a string-only sink), and an entry that no longer matches.
 * One file may list a key in several entries (one per sink and reason, e.g. a heading drawn marked
 * and a native header title): their calls add up.
 *
 * @param found - per repo-relative file, its plain calls of listed keys.
 * @param inventory - `fallback-isolation.json`.
 * @returns one sentence per problem, sorted; empty when they agree.
 */
export function isolationProblems(
  found: ReadonlyMap<string, readonly { key: string; line: number }[]>,
  inventory: FallbackIsolationInventory,
): string[] {
  const allowed = new Map<string, number>();
  for (const e of inventory.plainCalls) {
    const id = `${e.file}\u0000${e.key}`;
    allowed.set(id, (allowed.get(id) ?? 0) + e.calls);
  }
  const seen = new Map<string, { calls: number; lines: number[] }>();
  for (const [file, calls] of found)
    for (const c of calls) {
      const id = `${file}\u0000${c.key}`;
      const s = seen.get(id) ?? { calls: 0, lines: [] };
      s.calls += 1;
      s.lines.push(c.line);
      seen.set(id, s);
    }
  const problems: string[] = [];
  for (const [id, s] of seen) {
    const [file, key] = id.split("\u0000");
    const ok = allowed.get(id) ?? 0;
    if (s.calls > ok)
      problems.push(
        `${file}:${s.lines.join(",")}: "${key}" is listed in legal-fallback.keys but drawn with a plain t() ` +
          `(${s.calls} call(s), ${ok} allowed): draw it through useTn / <T>, or add it to fallback-isolation.json with its sink`,
      );
  }
  for (const [id, calls] of allowed) {
    const s = seen.get(id);
    if (!s || s.calls < calls) {
      const [file, key] = id.split("\u0000");
      problems.push(
        `fallback-isolation.json: ${file} "${key}" counts ${calls} plain call(s) but the file makes ${s?.calls ?? 0}: update the entry`,
      );
    }
  }
  return problems.sort();
}
