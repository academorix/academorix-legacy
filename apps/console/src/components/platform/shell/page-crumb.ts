import { useEffect, useSyncExternalStore } from "react";

/*
 * The record crumb: a record page names itself (`usePageCrumb(athlete.name)`) and the top bar
 * appends it after section › page. Cleared when the page unmounts; a page that has not loaded
 * its record passes null.
 */

/** The words a crumb shows: trimmed, and null for nothing to show. */
export function crumbLabel(label: string | null | undefined): string | null {
  return label?.trim() || null;
}

/** One crumb at a time, with listeners told only when it really changes. */
export function createCrumbStore() {
  let crumb: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: (): string | null => crumb,
    set(next: string | null): void {
      if (crumb === next) return;
      crumb = next;
      for (const l of listeners) l();
    },
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

const store = createCrumbStore();

/** The current record crumb (read by the top bar). */
export function useCurrentPageCrumb(): string | null {
  return useSyncExternalStore(store.subscribe, store.get, () => null);
}

/** Name the record this page shows, for the breadcrumb. */
export function usePageCrumb(label: string | null | undefined): void {
  const value = crumbLabel(label);
  useEffect(() => {
    store.set(value);
    return () => store.set(null);
  }, [value]);
}
