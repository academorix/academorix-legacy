/*
 * The strings of an app, one namespace at a time (ACA-3042; shared by the console and Oversight).
 *
 * A language's strings are cut at build time into a small CORE (`shell`: what the first screen paints
 * with) and REST (route namespaces, loaded with the screens that read them). The core of the source
 * language is preloaded with the page; the app paints once the core of the source language and of the
 * active language are in. A lazily imported module waits for its namespaces: the build wraps its
 * `import()` in `withStrings(import(…), [...])`, which loads them for the source language (every key's
 * fallback) and the active language beside the chunk, so a lazy screen suspends behind its own
 * skeleton and never paints a raw key.
 *
 * A key no loaded namespace holds is never shown raw while strings are still out: the app's
 * `missingText` shows nothing for it and asks for every namespace (`loadEverything`); once all are in,
 * a key that is still missing is a missing key (shown as the key, as before).
 *
 * The cut itself (planning, virtual modules, the `import()` rewrite) is `./split.ts`; this file is the
 * runtime half and has no build or DOM dependency.
 */

export type Strings = Readonly<Record<string, string>>;

/** What the build's loaders module exports (`loadersModule` in `./split.ts`). */
export interface StringsManifest {
  NAMESPACES: readonly string[];
  LOADERS: Readonly<
    Record<string, Readonly<Record<string, () => Promise<{ default: Record<string, string> }>>>>
  >;
}

/** The language every key falls back to. */
export const SOURCE_CATALOG = "en";
/** The core namespace: what the first screen paints with. */
export const SHELL_NAMESPACE = "shell";

const NO_MANIFEST: StringsManifest = { NAMESPACES: [], LOADERS: {} };

export interface StringsStore {
  /** The language a lazy module's strings are fetched for, beside English. */
  setActiveCatalog(catalog: string): void;
  activeCatalog(): string;
  /** Loads `namespaces` for each of `catalogs` (default: English and the active language). */
  ensure(namespaces: readonly string[], catalogs?: readonly string[]): Promise<void>;
  /**
   * The language overlay: the core and every namespace English already has, in `catalog` (and
   * English's core). The core comes first, so a switch paints as soon as it is in.
   */
  ensureLanguage(catalog: string): Promise<void>;
  /** `load` (a lazy module), resolved once its namespaces are in too. */
  withStrings<T>(load: Promise<T>, namespaces: readonly string[]): Promise<T>;
  /** Every namespace of `catalog` and of English. */
  loadEverything(catalog: string): Promise<void>;
  isLoaded(catalog: string, namespace: string): boolean;
  /** The namespaces of `catalog` that are in. */
  loaded(catalog: string): string[];
  /** Whether every namespace of `catalog` and of English is in (false until the manifest is). */
  complete(catalog: string): boolean;
  /** The loaded namespaces of `catalog`, merged (a new object after each load). */
  catalog(catalog: string): Strings;
  subscribe(listener: () => void): () => void;
  /** Bumps on every load: for `useSyncExternalStore`. */
  version(): number;
}

/**
 * A store over a manifest loader. A namespace that fails to load (offline, a deploy removed its
 * chunk) counts as loaded and empty: the fallbacks show, never a blank app.
 */
export function createStringsStore(
  loadManifest: () => Promise<StringsManifest>,
  /** Loaded with a catalogue's core (a language's font faces). */
  withCatalog: Readonly<Record<string, () => Promise<unknown>>> = {},
): StringsStore {
  let manifest: StringsManifest | null = null;
  let manifestLoad: Promise<StringsManifest> | null = null;
  const getManifest = () => {
    manifestLoad ??= loadManifest()
      .catch(() => NO_MANIFEST)
      .then((m) => (manifest = m));
    return manifestLoad;
  };
  const strings = new Map<string, Map<string, Strings>>();
  const pending = new Map<string, Promise<void>>();
  const merged = new Map<string, { version: number; value: Strings }>();
  const listeners = new Set<() => void>();
  let active = SOURCE_CATALOG;
  let version = 0;

  const put = (catalog: string, namespace: string, value: Strings) => {
    let byNs = strings.get(catalog);
    if (!byNs) strings.set(catalog, (byNs = new Map()));
    byNs.set(namespace, value);
    version++;
    for (const l of listeners) l();
  };

  const loadOne = (catalog: string, namespace: string): Promise<void> => {
    const key = `${namespace}\u0000${catalog}`;
    let p = pending.get(key);
    if (!p) {
      p = getManifest().then(async (m) => {
        const load = m.LOADERS[catalog]?.[namespace];
        const extra = namespace === SHELL_NAMESPACE ? withCatalog[catalog] : undefined;
        const [value] = await Promise.all([
          load
            ? load().then(
                (mod) => mod.default,
                () => ({}),
              )
            : Promise.resolve({}),
          extra?.().catch(() => undefined),
        ]);
        put(catalog, namespace, value);
      });
      pending.set(key, p);
    }
    return p;
  };

  const ensure: StringsStore["ensure"] = (namespaces, catalogs = [SOURCE_CATALOG, active]) =>
    Promise.all([...new Set(catalogs)].flatMap((c) => namespaces.map((ns) => loadOne(c, ns)))).then(
      () => undefined,
    );

  const isLoaded = (catalog: string, namespace: string) =>
    strings.get(catalog)?.has(namespace) ?? false;

  return {
    setActiveCatalog: (catalog) => {
      active = catalog;
    },
    activeCatalog: () => active,
    ensure,
    ensureLanguage: async (catalog) => {
      const catalogs = [SOURCE_CATALOG, catalog];
      await ensure([SHELL_NAMESPACE], catalogs);
      const rest = (strings.get(SOURCE_CATALOG)?.keys() ?? []) as Iterable<string>;
      await ensure(
        [...rest].filter((ns) => ns !== SHELL_NAMESPACE),
        catalogs,
      );
    },
    withStrings: (load, namespaces) => Promise.all([load, ensure(namespaces)]).then(([m]) => m),
    loadEverything: (catalog) =>
      getManifest().then((m) => ensure(m.NAMESPACES, [SOURCE_CATALOG, catalog])),
    isLoaded,
    loaded: (catalog) => [...(strings.get(catalog)?.keys() ?? [])],
    complete: (catalog) =>
      manifest !== null &&
      [SOURCE_CATALOG, catalog].every((c) => manifest!.NAMESPACES.every((ns) => isLoaded(c, ns))),
    catalog: (catalog) => {
      const hit = merged.get(catalog);
      if (hit?.version === version) return hit.value;
      const value: Record<string, string> = {};
      for (const part of strings.get(catalog)?.values() ?? []) Object.assign(value, part);
      merged.set(catalog, { version, value });
      return value;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => version,
  };
}
