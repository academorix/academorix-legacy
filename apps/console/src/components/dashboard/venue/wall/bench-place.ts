/*
 * Where and when the Venue bench puts the sun. The bench has a clock slider but no academy time zone (the live
 * page gets its zone with the live answer), so the clock it shows is read as the venue's own: the offset is the
 * pin's mean solar time (longitude / 15, in quarter hours), the pin's date is today at that offset. Without a
 * pin the device's own offset stands. Pure: no React, no three.js.
 */

export interface BenchPlace {
  date: string;
  utcOffset: number;
}

const MIN_OFFSET = -12;
const MAX_OFFSET = 14;

/** The UTC offset (hours, quarter hours kept) of a longitude's mean solar time. */
export function solarOffset(lng: number): number {
  if (!Number.isFinite(lng)) return 0;
  const raw = Math.round((lng / 15) * 4) / 4;
  return Math.min(MAX_OFFSET, Math.max(MIN_OFFSET, raw));
}

export function benchPlace(
  pin: { lat: number; lng: number } | null | undefined,
  now: Date = new Date(),
): BenchPlace {
  const utcOffset = pin ? solarOffset(pin.lng) : -now.getTimezoneOffset() / 60;
  const date = new Date(now.getTime() + utcOffset * 3_600_000).toISOString().slice(0, 10);
  return { date, utcOffset };
}
