/*
 * The sidebar's open/closed rules, as pure functions (no React, no router) so they are tested
 * on their own. The sidebar is an accordion: at most one group is open. Pressing a group only
 * ever toggles it; it never navigates (a page is opened by pressing a page).
 */

/** Press on a group header: closed → open (every other group closes); open → closed. */
export function toggleGroup(open: ReadonlySet<string>, id: string): Set<string> {
  return open.has(id) ? new Set() : new Set([id]);
}

/**
 * The tree reports the whole expanded set when its chevron is pressed. Reduce that to the
 * accordion: the newly opened group wins and the rest close; a group that was closed stays closed.
 */
export function accordionFromKeys(prev: ReadonlySet<string>, next: Iterable<string>): Set<string> {
  const keys = [...next];
  const added = keys.find((k) => !prev.has(k));
  if (added !== undefined) return new Set([added]);
  return new Set(keys.filter((k) => prev.has(k)).slice(0, 1));
}

/** Route change: the group that holds the page opens (and the others close); no group: keep. */
export function openForRoute(open: ReadonlySet<string>, group: string | null): Set<string> {
  if (!group) return new Set(open);
  return open.has(group) && open.size === 1 ? new Set(open) : new Set([group]);
}

/** A group is "marked" (bold, tinted icon) while it holds the current page, open or not. */
export const isGroupMarked = (group: string, currentGroup: string | null): boolean =>
  currentGroup === group;
