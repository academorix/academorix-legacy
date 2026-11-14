import type { SiteLiveItem, SiteWeekStart } from "@academorix/domain";

/*
 * What the "From your academy" sections work out from the public live data before drawing:
 * filter choices, the academy's week around today, trials still to come, map pins. Pure and
 * type-only imports, so scripts/site-live.test.mjs loads this file directly.
 */

// --- filters (plain in-page links, no script, no cookie) ---------------------------------------

/**
 * The most choices one section's filters offer: the stylesheet (styles/v3/51-live.css) has a rule
 * for each index from 1 to this, so a choice past it would show nothing.
 */
export const FILTER_MAX = 8;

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
export function splitting<T>(values: readonly T[], count: number, matches: (v: T) => number): T[] {
  const used = values.filter((v) => matches(v) > 0);
  return used.length >= 2 && used.some((v) => matches(v) < count) ? used : [];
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
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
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
