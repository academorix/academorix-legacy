/*
 * The Filter menu's rule (owner rule of 16 Nov 2026, W4: one menu with a count, never a row of
 * chips), with no React so a test can run it. Checked items ADD UP: an item is kept when it
 * matches any checked filter, and none checked keeps everything.
 */

/** The items kept by the checked filters. `match` says, for each filter, what it keeps. */
export function filterByAny<Item, Key extends string>(
  items: readonly Item[],
  checked: ReadonlySet<Key>,
  match: Readonly<Record<Key, (item: Item) => boolean>>,
): Item[] {
  if (checked.size === 0) return [...items];
  return items.filter((item) => {
    for (const key of checked) if (match[key]?.(item)) return true;
    return false;
  });
}

/** What the Filter button says in its name: how many are on (0 means the plain name). */
export function activeFilterCount(checked: ReadonlySet<string>): number {
  return checked.size;
}
