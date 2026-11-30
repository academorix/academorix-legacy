/*
 * R1-78 model, pure (no React, no aliases): which branches the map can place, how seasons lie on a
 * timeline, and how a sessions list is ordered. A branch without coordinates is listed and never
 * placed by guess; a season keeps the dates the server returned. Nothing here reads a server.
 */

export interface GeoLike {
  lat: number;
  lng: number;
}

/** A coordinate pair a map can draw: finite, inside the world, and not the (0, 0) placeholder. */
export function isPlaceable(p: GeoLike | null | undefined): p is GeoLike {
  if (!p) return false;
  const { lat, lng } = p;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  return !(lat === 0 && lng === 0);
}

/** Splits branches into the ones with usable coordinates and the ones only listed; order kept. */
export function splitPlaced<T extends { location?: GeoLike | null }>(
  branches: readonly T[],
): { placed: T[]; unplaced: T[] } {
  const placed: T[] = [];
  const unplaced: T[] = [];
  for (const b of branches) (isPlaceable(b.location) ? placed : unplaced).push(b);
  return { placed, unplaced };
}

export interface TimelineSeason {
  id: string;
  name: string;
  status: string;
  startsOn: string;
  endsOn: string;
}

export interface TimelineBar {
  id: string;
  /** Start and width as percentages of the whole range (logical start, so RTL mirrors). */
  start: number;
  width: number;
  startsOn: string;
  endsOn: string;
}

export interface Timeline {
  from: string;
  to: string;
  bars: TimelineBar[];
  /** Where today falls, or null when today is outside the range. */
  today: number | null;
}

const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/**
 * Seasons on one axis, from the earliest start to the latest end. A season whose dates are not
 * valid is left out (it stays in the table); an end before its start is drawn as one day.
 */
export function buildTimeline(seasons: readonly TimelineSeason[], today: string): Timeline | null {
  const ok = seasons.filter(
    (s) => Number.isFinite(day(s.startsOn)) && Number.isFinite(day(s.endsOn)),
  );
  if (ok.length === 0) return null;
  const lo = Math.min(...ok.map((s) => day(s.startsOn)));
  const hi = Math.max(lo + 86_400_000, ...ok.map((s) => day(s.endsOn) + 86_400_000));
  const span = hi - lo;
  const pct = (ms: number) => Math.round(((ms - lo) / span) * 10_000) / 100;
  const t = day(today);
  return {
    from: new Date(lo).toISOString().slice(0, 10),
    to: new Date(hi - 86_400_000).toISOString().slice(0, 10),
    bars: [...ok]
      .sort((a, b) => day(a.startsOn) - day(b.startsOn) || a.name.localeCompare(b.name))
      .map((s) => {
        const a = day(s.startsOn);
        const b = Math.max(day(s.endsOn) + 86_400_000, a + 86_400_000);
        return {
          id: s.id,
          start: pct(a),
          width: Math.round(((b - a) / span) * 10_000) / 100,
          startsOn: s.startsOn,
          endsOn: s.endsOn,
        };
      }),
    today: Number.isFinite(t) && t >= lo && t < hi ? pct(t) : null,
  };
}

/** The sessions list with this device first, the rest newest-active first. */
export function currentFirst<
  T extends { current?: boolean; lastActiveAt: string | null; createdAt: string },
>(sessions: readonly T[]): T[] {
  const at = (s: T) => Date.parse(s.lastActiveAt ?? s.createdAt) || 0;
  return [...sessions].sort((a, b) => Number(!!b.current) - Number(!!a.current) || at(b) - at(a));
}
