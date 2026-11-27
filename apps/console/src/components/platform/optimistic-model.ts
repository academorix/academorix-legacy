/**
 * The console's shared optimistic-update primitive (row 12.22), the pure part. Two shapes:
 *
 * - an **overlay**: a map of record id → the value the screen shows while a write is in flight
 *   (a board card in its new column, a toggled switch). The write's own result replaces it; a
 *   failure just drops the entry, so the screen falls back to what the server said.
 * - a **cache patch**: one item of a cached list changed in place, with the rollback that restores
 *   exactly that item (other items the server refreshed meanwhile are left alone).
 *
 * The hooks around them live in `optimistic.ts`; this file has no React so it tests under node.
 */

export type Overlay<V> = ReadonlyMap<string, V>;

/** The overlay with `id` showing `value`. */
export function overlaySet<V>(overlay: Overlay<V>, id: string, value: V): Overlay<V> {
  const next = new Map(overlay);
  next.set(id, value);
  return next;
}

/**
 * The overlay without `id`, but only while it still shows `value`: a later write to the same
 * record (a second drag before the first landed) keeps its own entry.
 */
export function overlayClear<V>(overlay: Overlay<V>, id: string, value: V): Overlay<V> {
  if (!overlay.has(id) || !Object.is(overlay.get(id), value)) return overlay;
  const next = new Map(overlay);
  next.delete(id);
  return next;
}

/** What the screen shows for `id`: the overlay's value, else the server's. */
export function overlayRead<V>(overlay: Overlay<V>, id: string, fallback: V): V {
  return overlay.has(id) ? (overlay.get(id) as V) : fallback;
}

/** `items` with the one whose id is `id` replaced by `patch(item)`; the same array when absent. */
export function patchItem<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  id: string,
  patch: (item: T) => T,
): readonly T[] {
  const at = items.findIndex((x) => idOf(x) === id);
  if (at < 0) return items;
  const next = items.slice();
  next[at] = patch(items[at] as T);
  return next;
}

/**
 * Patch one item and get its rollback. The rollback puts back the item as it was before the patch
 * (by id), leaving the rest of the current list as it is now.
 */
export function patchWithRollback<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  id: string,
  patch: (item: T) => T,
): { next: readonly T[]; rollback: (current: readonly T[]) => readonly T[] } {
  const before = items.find((x) => idOf(x) === id);
  return {
    next: patchItem(items, idOf, id, patch),
    rollback: (current) =>
      before === undefined ? current : patchItem(current, idOf, id, () => before),
  };
}
