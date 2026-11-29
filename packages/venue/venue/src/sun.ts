/*
 * The sun by place, date and time (G3): elevation and azimuth from the latitude, the longitude, the day of
 * the year and the local clock time with its UTC offset. Accurate to well under a degree, enough for
 * shadows. Pure: the caller passes the time, nothing reads a clock here.
 */

export interface SunPosition {
  /** Elevation above the horizon, radians (negative below). */
  el: number;
  /** Azimuth, radians clockwise from true north. */
  az: number;
  elDeg: number;
}

const RAD = Math.PI / 180;

/** Day of the year (1 to 366) of an ISO date "2026-11-12". */
export function dayOfYear(isoDate: string): number {
  const [y = 2026, mo = 1, d = 1] = isoDate.split("-").map(Number);
  return Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 0)) / 86_400_000);
}

export function sunPosition(opts: {
  lat: number;
  lng: number;
  /** Day of the year, 1 to 366. */
  day: number;
  /** Local clock time, decimal hours (17.5 = 17:30). */
  hour: number;
  /** The local clock's offset from UTC, hours (Dubai +4). */
  utcOffset: number;
}): SunPosition {
  const { lat, lng, day, hour, utcOffset } = opts;
  const g = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24);
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const solarMinutes = hour * 60 + eqTime + 4 * lng - 60 * utcOffset;
  const ha = (solarMinutes / 4 - 180) * RAD;
  const phi = lat * RAD;
  const sinEl = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const cosAz = (Math.sin(decl) - sinEl * Math.sin(phi)) / (Math.cos(el) * Math.cos(phi) || 1e-9);
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  if (ha > 0) az = 2 * Math.PI - az;
  return { el, az, elDeg: el / RAD };
}

/** The default place when a venue has no pin yet: Dubai (the sample academy's zone). */
export const DEFAULT_PIN = { lat: 25.2, lng: 55.27 };
