import { use, type ReactNode } from "react";

import { SOURCE_CATALOG, type StringsStore } from "./store";

/*
 * The Suspense gate for strings (ACA-3042; ui.md 5g.13): a screen that reads namespaces the build's
 * `import()` wrapper could not name (a screen opened without a lazy import, a part a tab loads) wraps
 * itself in `<StringsGate>`. It suspends, behind the route's own skeleton, until the namespaces are in
 * for the source language and the active one, so the screen never paints a raw key and never shifts
 * when its text arrives.
 */

/** One request per store and namespace list: the promise `use` waits on must be the same each render. */
const gates = new WeakMap<StringsStore, Map<string, Promise<void>>>();

function gate(store: StringsStore, namespaces: readonly string[]): Promise<void> | null {
  const catalogs = [SOURCE_CATALOG, store.activeCatalog()];
  const loaded = namespaces.every((ns) => catalogs.every((c) => store.isLoaded(c, ns)));
  if (loaded) return null;
  let byKey = gates.get(store);
  if (!byKey) gates.set(store, (byKey = new Map()));
  const key = `${store.activeCatalog()}\u0000${[...namespaces].sort().join("\u0000")}`;
  let p = byKey.get(key);
  if (!p) {
    p = store.ensure(namespaces).then(() => void byKey.delete(key));
    byKey.set(key, p);
  }
  return p;
}

export interface StringsGateProps {
  store: StringsStore;
  /** The namespaces the screen reads (the core is always there). */
  namespaces: readonly string[];
  children?: ReactNode;
}

/** Renders `children` once `namespaces` are in; until then it suspends (the nearest Suspense shows). */
export function StringsGate({ store, namespaces, children }: StringsGateProps) {
  const waiting = gate(store, namespaces);
  if (waiting) use(waiting);
  return children ?? null;
}
