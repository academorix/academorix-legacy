import type { Catalog } from "./translator";

/** A module's messages for one namespace (a package or service), keys already fully dotted. */
export interface MessageModule<N extends string = string, C extends Catalog = Catalog> {
  readonly namespace: N;
  readonly messages: C;
}

/** Declares a namespace's source catalog; `MessageKey<typeof mod.messages>` types its keys. */
export function defineMessages<const N extends string, const C extends Catalog>(
  namespace: N,
  messages: C,
): MessageModule<N, C> {
  for (const key of Object.keys(messages)) {
    if (key !== namespace && !key.startsWith(`${namespace}.`)) {
      throw new Error(`defineMessages("${namespace}"): key "${key}" is outside the namespace`);
    }
  }
  return { namespace, messages };
}

/** `locales/<lang>/<namespace>.json` loaders per catalog code — usually `() => import("./ar/x.json")`. */
export type NamespaceLoaders = Readonly<
  Record<string, () => Promise<Catalog | { default: Catalog }>>
>;

export interface MessageRegistry {
  /** Registers a namespace's per-catalog loaders; registering the same namespace twice throws. */
  register(namespace: string, loaders: NamespaceLoaders): void;
  namespaces(): string[];
  /** Loads (once) the namespaces for a catalog code; resolves to their merged flat catalog. */
  load(catalog: string, namespaces?: readonly string[]): Promise<Catalog>;
  /** Merged catalog of what is loaded so far — feed to `createI18n({ catalogs })`. */
  loaded(catalog: string): Catalog;
}

export function createMessageRegistry(): MessageRegistry {
  const sources = new Map<string, NamespaceLoaders>();
  const cache = new Map<string, Promise<Catalog>>(); // `${catalog}\0${namespace}`
  const done = new Map<string, Record<string, Catalog>>(); // catalog → namespace → messages

  const loaded = (catalog: string): Catalog =>
    Object.assign({}, ...Object.values(done.get(catalog) ?? {}));

  return {
    register(namespace, loaders) {
      if (sources.has(namespace)) throw new Error(`namespace "${namespace}" already registered`);
      sources.set(namespace, loaders);
    },
    namespaces: () => [...sources.keys()],
    async load(catalog, namespaces = [...sources.keys()]) {
      await Promise.all(
        namespaces.map((ns) => {
          const id = `${catalog}\0${ns}`;
          let p: Promise<Catalog> | undefined = cache.get(id);
          if (!p) {
            const loader = sources.get(ns)?.[catalog];
            if (!loader) throw new Error(`no "${catalog}" messages registered for "${ns}"`);
            const loading: Promise<Catalog> = loader().then((m) => {
              const messages = (
                "default" in m && typeof m.default === "object" ? m.default : m
              ) as Catalog;
              done.set(catalog, { ...done.get(catalog), [ns]: messages });
              return messages;
            });
            loading.catch(() => cache.delete(id)); // a failed load can be retried
            cache.set(id, loading);
            p = loading;
          }
          return p;
        }),
      );
      return loaded(catalog);
    },
    loaded,
  };
}
