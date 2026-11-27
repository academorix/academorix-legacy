/*
 * The order of the records a list shows right now (its filter, search and sort applied),
 * so a record drawer opened from it can step to the previous / next one. A list publishes its
 * ids under a key (the table id); a drawer reads them. Plain module state: a route drawer is not
 * inside its list's React tree (the shell renders the page and the drawer as siblings).
 * Moved from the console (T18) into the kit (ACA-1292); Oversight's local copy is gone.
 */

export interface PagerPosition {
  /** 1-based. */
  index: number;
  total: number;
  prev?: string;
  next?: string;
}

/** Where `id` sits in `ids`, or null when the list does not show it (or there is no list). */
export function pagerPosition(
  ids: readonly string[] | undefined,
  id: string | null | undefined,
): PagerPosition | null {
  if (!ids || !id) return null;
  const at = ids.indexOf(id);
  if (at < 0) return null;
  return { index: at + 1, total: ids.length, prev: ids[at - 1], next: ids[at + 1] };
}

export const sameOrder = (a: readonly string[] | undefined, b: readonly string[]) =>
  !!a && a.length === b.length && a.every((x, i) => x === b[i]);

const orders = new Map<string, { ids: readonly string[]; owner: symbol }>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Publish a list's current order; a repeat of the same order is a no-op. */
export function publishListOrder(key: string, ids: readonly string[], owner: symbol): void {
  const cur = orders.get(key);
  if (cur && cur.owner === owner && sameOrder(cur.ids, ids)) return;
  orders.set(key, { ids, owner });
  emit();
}

/** The list left the screen: forget its order (only if it is still the one that published). */
export function withdrawListOrder(key: string, owner: symbol): void {
  if (orders.get(key)?.owner !== owner) return;
  orders.delete(key);
  emit();
}

export const readListOrder = (key: string) => orders.get(key)?.ids;

export function subscribeListOrders(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The same route for another record: the path segment that is `from` becomes `to`. */
export const swapPathId = (pathname: string, from: string, to: string) =>
  pathname
    .split("/")
    .map((part) => (part === from ? to : part))
    .join("/");
