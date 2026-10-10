/*
 * ⌘K "Recent" (spec 051 D7): the last areas a person opened, as nav item ids, newest first.
 * Kept per user in localStorage. Ids only: no record names, so nothing personal is stored.
 */

const MAX = 8;
const keyFor = (userId: string) => `academorix.console.recent.${userId}`;

export function readRecents(userId: string | null): string[] {
  if (!userId) return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyFor(userId)) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === "string").slice(0, MAX)
      : [];
  } catch {
    return [];
  }
}

/** Move `navId` to the front (deduplicated, capped). Returns the new list. */
export function pushRecent(list: readonly string[], navId: string): string[] {
  return [navId, ...list.filter((x) => x !== navId)].slice(0, MAX);
}

export function rememberRecent(userId: string | null, navId: string): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(
      keyFor(userId),
      JSON.stringify(pushRecent(readRecents(userId), navId)),
    );
  } catch {
    /* storage blocked */
  }
}
