import type { SiteLiveItem, SiteWeekStart } from "@academorix/domain";

import { zonedWallParts } from "../../../functions/intl.function.ts";

/*
 * What the "From your academy" sections work out from the public live data before drawing:
 * filter choices, the academy's week around today, trials still to come, map pins. Pure and
 * type-only imports, so scripts/__tests__/site-live.test.mjs loads this file directly.
 */

// --- filters (plain links read on the server, no script, no cookie) ------------------------------

/** The age bands of the programmes filter (the canvas: 4 to 7, 8 to 11, 12 to 16, older). */
export const AGE_BANDS: readonly { min: number; max: number | null }[] = [
  { min: 0, max: 7 },
  { min: 8, max: 11 },
  { min: 12, max: 16 },
  { min: 17, max: null },
];

type Band = (typeof AGE_BANDS)[number];

/** Whether a group's ages meet a band. A group with no ages is for every age. */
export function inBand(item: Pick<SiteLiveItem, "minAge" | "maxAge">, band: Band): boolean {
  const lo = typeof item.minAge === "number" ? item.minAge : 0;
  const hi = typeof item.maxAge === "number" ? item.maxAge : Number.POSITIVE_INFINITY;
  return lo <= (band.max ?? Number.POSITIVE_INFINITY) && hi >= band.min;
}

/**
 * A filter's choices only when it splits the list: at least two choices, and at least one that
 * leaves something out. Otherwise none (the row is not drawn: a one-sport academy has no sport
 * filter).
 */
export function splitting<T>(values: readonly T[], count: number, countOf: (v: T) => number): T[] {
  const used = values.filter((v) => countOf(v) > 0);
  return used.length >= 2 && used.some((v) => countOf(v) < count) ? used : [];
}

/** The age bands that split these groups. */
export const ageChoices = (items: readonly SiteLiveItem[]): Band[] =>
  splitting(AGE_BANDS, items.length, (b) => items.filter((i) => inBand(i, b)).length);

/** The weekdays of the academy's week (0 = Sunday), in its order, from its first day. */
export function weekOrder(start: SiteWeekStart | undefined): number[] {
  const first = start === "mon" ? 1 : start === "sat" ? 6 : 0;
  return Array.from({ length: 7 }, (_, i) => (first + i) % 7);
}

/** The sports that split these places, each once, in the order they first appear. */
export const sportChoices = (items: readonly SiteLiveItem[], known: (key: string) => boolean) =>
  splitting(
    [...new Set(items.flatMap((i) => i.sports ?? []))].filter(known),
    items.length,
    (k) => items.filter((i) => (i.sports ?? []).includes(k)).length,
  );

// --- the academy's week around today ----------------------------------------------------------

export interface WallNow {
  /** `YYYY-MM-DD` in the academy's time zone. */
  date: string;
  /** 0 = Sunday. */
  weekday: number;
  /** `YYYY-MM-DDTHH:mm`, comparable with the live data's wall times. */
  wall: string;
}

/** Now as a wall clock in `timeZone` (an unknown zone reads as UTC, never a crash). */
export function wallNow(now: Date, timeZone: string): WallNow {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = zonedWallParts(now, timeZone);
  } catch {
    return wallNow(now, "UTC");
  }
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  const date = `${p("year")}-${p("month")}-${p("day")}`;
  return {
    date,
    weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
    wall: `${date}T${p("hour")}:${p("minute")}`,
  };
}

/** The seven days of the academy's week that holds `today`, in its order, with their dates. */
export function weekAround(
  today: Pick<WallNow, "date" | "weekday">,
  start: SiteWeekStart | undefined,
): { weekday: number; date: string }[] {
  const order = weekOrder(start);
  const back = order.indexOf(today.weekday);
  const base = Date.parse(`${today.date}T12:00:00Z`);
  return order.map((weekday, i) => ({
    weekday,
    date: new Date(base + (i - back) * 86_400_000).toISOString().slice(0, 10),
  }));
}

/** The groups training on a weekday, by start time (then by name), one entry per slot. */
export function dayRows(
  items: readonly SiteLiveItem[],
  weekday: number,
  label: (item: SiteLiveItem) => string,
): { item: SiteLiveItem; start: string; end: string }[] {
  return items
    .flatMap((item) =>
      (item.slots ?? [])
        .filter((s) => s.weekday === weekday)
        .map((s) => ({ item, start: s.start, end: s.end })),
    )
    .sort((a, b) => a.start.localeCompare(b.start) || label(a.item).localeCompare(label(b.item)));
}

/** Trials that have not ended yet (wall times compare as text), soonest first. */
export const upcomingTrials = (items: readonly SiteLiveItem[], nowWall: string) =>
  items
    .filter((i) => !!i.startsAt && (i.endsAt ?? i.startsAt) > nowWall)
    .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));

// --- the static map (decision D: no tiles, no script) -----------------------------------------

export interface MapPin {
  key: string;
  /** The number on the pin and in the list (1-based, the list's order). */
  n: number;
  /** Percent across and down the panel; null for a place with no location (listed, no pin). */
  x: number | null;
  y: number | null;
}

/**
 * Pins placed by their relative latitude and longitude inside the bounds of the located places,
 * kept clear of the panel's edges (a pin stands above its point). One place sits in the middle.
 */
export function mapPins(items: readonly Pick<SiteLiveItem, "key" | "location">[]): MapPin[] {
  const at = items.flatMap((i) => (i.location ? [i.location] : []));
  const lats = at.map((l) => l.lat);
  const lngs = at.map((l) => l.lng);
  const [minLat, maxLat] = [Math.min(...lats), Math.max(...lats)];
  const [minLng, maxLng] = [Math.min(...lngs), Math.max(...lngs)];
  const scale = (v: number, lo: number, hi: number, from: number, to: number) =>
    Math.abs(hi - lo) < 1e-9 ? (from + to) / 2 : from + ((v - lo) / (hi - lo)) * (to - from);
  const round = (v: number) => Math.round(v * 10) / 10;
  return items.map((i, idx) =>
    i.location
      ? {
          key: i.key,
          n: idx + 1,
          x: round(scale(i.location.lng, minLng, maxLng, 14, 86)),
          // North is up: the highest latitude is nearest the top.
          y: round(scale(i.location.lat, maxLat, minLat, 26, 84)),
        }
      : { key: i.key, n: idx + 1, x: null, y: null },
  );
}

// --- filters from the address's query -----------------------------------------------------------

/*
 * The live sections' filters, read on the server from the address's query (canvas SiteProgrammes,
 * SiteTimetable, SiteGenStates "A filtered timetable with no match": `/timetable?sport=tennis`).
 * Plain links, no script, no cookie: a choice is a link to the same page with one parameter
 * changed, so the address can be shared and Back undoes it. Every value is checked: a sport the
 * registry knows, a branch key of the site's own branches, an age band of the list; anything else
 * is ignored (the filter reads as "all").
 *
 *   sport    a registry sport key                 ?sport=football
 *   branch   a branch's public key on this site   ?branch=b1
 *   age      an age band: "4-7", "8-11", "17+"    ?age=8-11
 *   day      the phone timetable's day             ?day=mon
 *   view     the desktop timetable as a list       ?view=list
 *   photos   the gallery's page, from 2           ?photos=2
 */

/** A page's query parameters, name to first value (`SiteQuery` in ../ctx.ts). */
export type LiveQuery = Readonly<Record<string, string>>;

export interface LiveFilter {
  sport: string | null;
  branch: string | null;
  /** Index into AGE_BANDS, or null. */
  age: number | null;
}

/** A filter's parameter names, in the order an address writes them. */
export const FILTER_PARAMS = ["sport", "branch", "age", "day", "view"] as const;
export type FilterParam = (typeof FILTER_PARAMS)[number];

const BRANCH_KEY = /^[A-Za-z0-9_-]{1,40}$/;

/** An age band as the address writes it. */
export const bandParam = (i: number): string => {
  const b = AGE_BANDS[i]!;
  return b.max === null ? `${b.min}+` : `${b.min}-${b.max}`;
};

/**
 * The filter the address asks for, each value checked against what this page can offer: `sports`
 * (registry keys the items carry) and `branches` (the site's branch keys).
 */
export function readFilter(
  query: LiveQuery | undefined,
  o: { sports: ReadonlySet<string>; branches: ReadonlySet<string> },
): LiveFilter {
  const q = query ?? {};
  const sport = q.sport && o.sports.has(q.sport) ? q.sport : null;
  const branch =
    q.branch && BRANCH_KEY.test(q.branch) && o.branches.has(q.branch) ? q.branch : null;
  const i = q.age ? AGE_BANDS.findIndex((_, n) => bandParam(n) === q.age) : -1;
  return { sport, branch, age: i >= 0 ? i : null };
}

/** Whether an item matches the filter (an item without the value never matches a chosen one). */
export function matches(item: SiteLiveItem, f: LiveFilter): boolean {
  if (f.sport && !(item.sports ?? []).includes(f.sport)) return false;
  if (f.branch && item.branch !== f.branch) return false;
  if (f.age !== null && !inBand(item, AGE_BANDS[f.age]!)) return false;
  return true;
}

export const isFiltered = (f: LiveFilter): boolean =>
  f.sport !== null || f.branch !== null || f.age !== null;

/**
 * This page's address (`base`, its href in the visited language) with one filter set (or cleared
 * with null), the other filters kept and the gallery's page dropped: `/timetable?sport=tennis`.
 * `anchor` brings the visitor back to the section they filtered.
 */
export function filterHref(
  base: string,
  query: LiveQuery | undefined,
  change: Partial<Record<FilterParam, string | null>>,
  anchor?: string,
  /** Parameters every link keeps as they are (a widget frame's options), written first. */
  keep?: Readonly<Record<string, string>>,
): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(keep ?? {}))
    if (!(FILTER_PARAMS as readonly string[]).includes(k)) q.set(k, v);
  for (const k of FILTER_PARAMS) {
    const v = k in change ? change[k] : query?.[k];
    if (v) q.set(k, v);
  }
  const s = q.toString();
  return `${base}${s ? `?${s}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/** The address's names for the weekdays (0 Sunday), as `?day=` writes them. */
export const DAY_PARAMS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** The weekday `?day=` asks for, or null when it names none. */
export function dayOf(query: LiveQuery | undefined): number | null {
  const i = (DAY_PARAMS as readonly string[]).indexOf(query?.day ?? "");
  return i >= 0 ? i : null;
}

/**
 * Whether the address asks for the timetable as a list (`?view=list`, canvas SiteTimetable's "Show
 * as a list"): the days one under another instead of the week grid. A phone always draws its day
 * list, so only a desktop sees the difference.
 */
export const listView = (query: LiveQuery | undefined): boolean => query?.view === "list";

/** The gallery's page from the query: 1 when absent or out of range. */
export function pageOf(query: LiveQuery | undefined, pages: number): number {
  const n = Number(query?.photos ?? "1");
  return Number.isInteger(n) && n >= 1 && n <= pages ? n : 1;
}
