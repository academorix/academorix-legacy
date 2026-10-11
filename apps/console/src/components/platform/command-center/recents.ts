/*
 * ⌘K "Recent" (spec 051 D7): the last areas a person opened, as nav item ids, newest first.
 * Kept per user in localStorage. Ids only: no record names, so nothing personal is stored.
 * "Frequent" (spec 056 §3) is the same idea: command ids and how often each was run.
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

const FREQ_MAX = 60;
const freqKey = (userId: string) => `academorix.console.frequent.${userId}`;

export function readFrequent(userId: string | null): Record<string, number> {
  if (!userId) return {};
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(freqKey(userId)) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        (e): e is [string, number] => typeof e[1] === "number" && e[1] > 0,
      ),
    );
  } catch {
    return {};
  }
}

/** Count one run; keeps the `FREQ_MAX` most used ids. Returns the new counts. */
export function bumpFrequent(counts: Record<string, number>, id: string): Record<string, number> {
  const next = { ...counts, [id]: (counts[id] ?? 0) + 1 };
  return Object.fromEntries(
    Object.entries(next)
      .sort((a, b) => b[1] - a[1])
      .slice(0, FREQ_MAX),
  );
}

export function rememberFrequent(userId: string | null, id: string): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(
      freqKey(userId),
      JSON.stringify(bumpFrequent(readFrequent(userId), id)),
    );
  } catch {
    /* storage blocked */
  }
}

/** The ids run at least twice, most used first. */
export function topFrequent(counts: Record<string, number>, limit: number): string[] {
  return Object.entries(counts)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);
}
