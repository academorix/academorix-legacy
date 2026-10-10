/*
 * Display conversions for wearable metrics. Storage and the API stay SI (m, s, m/s);
 * the console shows metric. Mirrors packages/footbar/src/units.ts (metric only) so the
 * console doesn't take a dependency on the provider adapter.
 */

import { formatNumber } from "../datetime";

const fmt = (n: number, digits: number) =>
  formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const mpsToKmh = (mps: number) => mps * 3.6;
export const metersToKm = (m: number) => m / 1000;

/** "30.2 km/h". */
export function formatSpeed(mps: number | null | undefined): string {
  if (mps === null || mps === undefined) return "—";
  return `${fmt(mpsToKmh(mps), 1)} km/h`;
}

/** "6.42 km" / "850 m". */
export function formatDistance(m: number | null | undefined): string {
  if (m === null || m === undefined) return "—";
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
