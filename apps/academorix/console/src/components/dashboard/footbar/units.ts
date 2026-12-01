/*
 * Display conversions for wearable metrics. Storage and the API stay SI (m, s, m/s); the
 * console shows the academy's unit system (setting `units.system`, Settings → General → Units,
 * read through `useUnitFormat`). Metric mirrors packages/shared/integrations/footbar/src/core/epts/units.ts so the console
 * doesn't take a dependency on the provider adapter.
 */

import { formatNumber } from "../datetime.ts";
export type UnitSystem = "metric" | "imperial";

const fmt = (n: number, digits: number) =>
  formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });

const METERS_PER_MILE = 1609.344;
const YARDS_PER_METER = 1.0936133;

export const mpsToKmh = (mps: number) => mps * 3.6;
export const mpsToMph = (mps: number) => (mps * 3600) / METERS_PER_MILE;
export const metersToKm = (m: number) => m / 1000;

/** "30.2 km/h" / "18.8 mph". */
export function formatSpeed(mps: number | null | undefined, units: UnitSystem = "metric"): string {
  if (mps === null || mps === undefined) return "—";
  return units === "imperial" ? `${fmt(mpsToMph(mps), 1)} mph` : `${fmt(mpsToKmh(mps), 1)} km/h`;
}

/** "6.42 km" / "850 m"; imperial "3.99 mi" / "930 yd". */
export function formatDistance(m: number | null | undefined, units: UnitSystem = "metric"): string {
  if (m === null || m === undefined) return "—";
  if (units === "imperial")
    return m >= METERS_PER_MILE
      ? `${fmt(m / METERS_PER_MILE, 2)} mi`
      : `${fmt(Math.round(m * YARDS_PER_METER), 0)} yd`;
  return m >= 1000 ? `${fmt(metersToKm(m), 2)} km` : `${fmt(Math.round(m), 0)} m`;
}

/** "1:32:05" or "32:05". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "54%". */
export const formatPercent = (pct: number | null | undefined) =>
  pct === null || pct === undefined ? "—" : `${Math.round(pct)}%`;

/** Whole number with grouping ("1,204"). */
export const formatCount = (n: number) => formatNumber(n);
