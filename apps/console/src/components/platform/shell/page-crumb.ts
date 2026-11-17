import { useEffect, useSyncExternalStore } from "react";

/*
 * The record crumb: a record page names itself (`usePageCrumb(athlete.name)`) and the top bar
 * appends it after section › page. Cleared when the page unmounts; a page that has not loaded
 * its record passes null.
 */

let crumb: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (crumb === next) return;
  crumb = next;
  for (const l of listeners) l();
}

/** The current record crumb (read by the top bar). */
export function useCurrentPageCrumb(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => crumb,
    () => null,
  );
}

/** Name the record this page shows, for the breadcrumb. */
export function usePageCrumb(label: string | null | undefined): void {
  const value = label?.trim() || null;
  useEffect(() => {
    set(value);
    return () => set(null);
  }, [value]);
}
