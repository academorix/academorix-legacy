/*
 * ⌘K "Recent" (ui.md 5g.3): the last eight pages and records a person opened, newest first. Kept per
 * user in localStorage and cleared at sign-out (`clearRecents`). A page is a nav item id; a record
 * carries its address and the words it showed, which is why it is cleared and never synced.
 * "Frequent" (spec 056 §3) is the same idea: command ids and how often each was run.
 */

const MAX = 8;
const PREFIX = "academorix.console.recent.";
const keyFor = (userId: string) => `${PREFIX}${userId}`;

/** A record the person opened from search: where it opens and the words it showed. */
export interface RecentRecord {
  href: string;
  label: string;
  /** The search kind (`athlete`, `invoice` …), for the icon. */
  kind: string;
}

/** One Recent entry: a page (a nav item id) or a record. Newest first, eight at most. */
export type RecentItem = { page: string } | { record: RecentRecord };

const isRecord = (x: unknown): x is RecentRecord =>
  !!x &&
  typeof x === "object" &&
  typeof (x as RecentRecord).href === "string" &&
  (x as RecentRecord).href.startsWith("/") &&
  !(x as RecentRecord).href.startsWith("//") &&
  typeof (x as RecentRecord).label === "string" &&
  typeof (x as RecentRecord).kind === "string";

const sameItem = (a: RecentItem, b: RecentItem): boolean =>
  "page" in a ? "page" in b && a.page === b.page : "record" in b && a.record.href === b.record.href;

/** Parse stored JSON: strings are pages (the older format), objects are pages or records. */
export function parseRecents(raw: unknown): RecentItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentItem[] = [];
  for (const x of raw) {
    if (typeof x === "string") out.push({ page: x });
    else if (x && typeof x === "object" && typeof (x as { page?: unknown }).page === "string")
      out.push({ page: (x as { page: string }).page });
    else if (x && typeof x === "object" && isRecord((x as { record?: unknown }).record))
      out.push({ record: (x as { record: RecentRecord }).record });
  }
  return out.slice(0, MAX);
}

/** Move `item` to the front (deduplicated, capped). Returns the new list. */
export function pushRecentItem(list: readonly RecentItem[], item: RecentItem): RecentItem[] {
  return [item, ...list.filter((x) => !sameItem(x, item))].slice(0, MAX);
}

/**
 * Keep only what the person may still open (a role or module change, a removed page):
 * `hasPage` answers for a nav id, `canOpen` for a record's address.
 */
export function stillOpenable(
  list: readonly RecentItem[],
  canOpen: (href: string) => boolean,
  hasPage: (navId: string) => boolean,
): RecentItem[] {
  return list.filter((x) =>
    "page" in x ? hasPage(x.page) : canOpen(x.record.href.split(/[?#]/)[0] ?? x.record.href),
  );
}

export function readRecentItems(userId: string | null): RecentItem[] {
  if (!userId) return [];
  try {
    return parseRecents(JSON.parse(window.localStorage.getItem(keyFor(userId)) ?? "[]"));
  } catch {
    return [];
  }
}

/** The page ids only (the shell's older reader). */
export function readRecents(userId: string | null): string[] {
  return readRecentItems(userId).flatMap((x) => ("page" in x ? [x.page] : []));
}

/** Move `navId` to the front (deduplicated, capped). Returns the new list. */
export function pushRecent(list: readonly string[], navId: string): string[] {
  return [navId, ...list.filter((x) => x !== navId)].slice(0, MAX);
}

function remember(userId: string | null, item: RecentItem): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(
      keyFor(userId),
      JSON.stringify(pushRecentItem(readRecentItems(userId), item)),
    );
  } catch {
    /* storage blocked */
  }
}

export const rememberRecent = (userId: string | null, navId: string): void =>
  remember(userId, { page: navId });

export const rememberRecentRecord = (userId: string | null, record: RecentRecord): void =>
  remember(userId, { record });

/** Sign-out: nobody after this person sees what they opened. Frequent counts hold ids only and stay. */
export function clearRecents(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.localStorage.removeItem(k));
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
