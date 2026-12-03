/*
 * ⌘K "Recent" (ui.md 5g.3): the last eight pages and records a person opened, newest first. Kept per
 * user in localStorage and cleared at sign-out (`clearRecents`). A page is a nav item id; a record
 * is stored as its address and kind only. The words it showed (a person's name, an invoice title)
 * stay in this tab's memory and are never written to storage (AGENTS.md: no name cached in webview
 * storage); after a reload a record whose words are gone is left out until it is opened again.
 * "Frequent" (spec 056 §3) is the same idea: command ids and how often each was run.
 */

/** How many pages and records Recent keeps (the palette's foot line names it). */
export const RECENT_MAX = 8;
const MAX = RECENT_MAX;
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

/** What storage keeps of a record: never its words. */
type StoredRecord = Omit<RecentRecord, "label">;

const isStoredRecord = (x: unknown): x is StoredRecord =>
  !!x &&
  typeof x === "object" &&
  typeof (x as StoredRecord).href === "string" &&
  (x as StoredRecord).href.startsWith("/") &&
  !(x as StoredRecord).href.startsWith("//") &&
  typeof (x as StoredRecord).kind === "string";

/** The words each record showed, for this tab only (key: user and address). */
const labels = new Map<string, string>();
const labelKey = (userId: string, href: string) => `${userId}\n${href}`;

const sameItem = (a: RecentItem, b: RecentItem): boolean =>
  "page" in a ? "page" in b && a.page === b.page : "record" in b && a.record.href === b.record.href;

/**
 * Parse stored JSON: strings are pages (the older format), objects are pages or records. A record
 * shows only with words from `labelOf` (this tab's memory); without them it is left out. Words an
 * older version stored are ignored.
 */
export function parseRecents(
  raw: unknown,
  labelOf: (href: string) => string | undefined = () => undefined,
): RecentItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentItem[] = [];
  for (const x of raw) {
    if (typeof x === "string") out.push({ page: x });
    else if (x && typeof x === "object" && typeof (x as { page?: unknown }).page === "string")
      out.push({ page: (x as { page: string }).page });
    else if (x && typeof x === "object" && isStoredRecord((x as { record?: unknown }).record)) {
      const { href, kind } = (x as { record: StoredRecord }).record;
      const label = labelOf(href);
      if (label) out.push({ record: { href, kind, label } });
    }
  }
  return out.slice(0, MAX);
}

/** The stored form of a list: records without their words. */
export function storableRecents(list: readonly RecentItem[]): unknown[] {
  return list.map((x) =>
    "page" in x ? { page: x.page } : { record: { href: x.record.href, kind: x.record.kind } },
  );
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
    return parseRecents(JSON.parse(window.localStorage.getItem(keyFor(userId)) ?? "[]"), (href) =>
      labels.get(labelKey(userId, href)),
    );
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
  if ("record" in item) labels.set(labelKey(userId, item.record.href), item.record.label);
  try {
    window.localStorage.setItem(
      keyFor(userId),
      JSON.stringify(storableRecents(pushRecentItem(readRecentItems(userId), item))),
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
  labels.clear();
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
