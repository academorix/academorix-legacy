/*
 * Which side-list groups are open (ui.md L15), as pure functions: no React, no router, storage passed in.
 * Closed by default; the group holding the current page is open; what a person opens or closes is
 * remembered per person per device. A group of more than `INDEX_AFTER` entries is not listed: it links
 * to its index page.
 */

export const OPEN_STORAGE_KEY = "academorix.console.rail.open";
/** The settings side list remembers its own groups. */
export const SETTINGS_OPEN_STORAGE_KEY = "academorix.console.settings.open";

/** More entries than this and the group links to its index page instead of listing them. */
export const INDEX_AFTER = 12;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The remembered open groups; an unreadable or odd value is "none remembered". */
export function loadOpen(
  store: KeyValueStore | null,
  storageKey: string = OPEN_STORAGE_KEY,
): Set<string> {
  try {
    const raw = store?.getItem(storageKey);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((k): k is string => typeof k === "string"));
  } catch {
    return new Set();
  }
}

/** Remember the open groups; storage that refuses (private mode, quota) is ignored. */
export function saveOpen(
  store: KeyValueStore | null,
  open: ReadonlySet<string>,
  storageKey: string = OPEN_STORAGE_KEY,
): void {
  try {
    store?.setItem(storageKey, JSON.stringify([...open].sort()));
  } catch {
    // Not remembering is fine; the list still works.
  }
}

/** Press on a group header: it flips; the others stay as they were. */
export function toggleOpen(open: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(open);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The tree reports its whole expanded set; keep it as the person's choice. */
export const fromKeys = (next: Iterable<string>): Set<string> => new Set(next);

/** The route changed: the group holding the page opens; nothing else changes. */
export function openHolder(open: ReadonlySet<string>, holder: string | null): Set<string> {
  if (!holder || open.has(holder)) return new Set(open);
  return new Set(open).add(holder);
}

/** A group lists its entries, or (too many) links to its index page. */
export const listing = (entries: number): "list" | "index" =>
  entries > INDEX_AFTER ? "index" : "list";
