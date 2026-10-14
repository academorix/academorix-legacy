/**
 * Footbar reports SI units (m, s, m/s). These convert for display; storage
 * stays SI. Screens pass the tenant/user unit system — never guess by locale.
 */

export type UnitSystem = "metric" | "imperial";

export const mpsToKmh = (mps: number) => mps * 3.6;
export const mpsToMph = (mps: number) => mps * 2.236_936_3;
export const metersToKm = (m: number) => m / 1000;
export const metersToMiles = (m: number) => m / 1609.344;
export const metersToYards = (m: number) => m / 0.9144;

const fmt = (n: number, digits: number) =>
  n.toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** "30.2 km/h" / "18.8 mph". */
export function formatSpeed(mps: number | null, system: UnitSystem = "metric"): string {
  if (mps === null) return "—";
  return system === "metric" ? `${fmt(mpsToKmh(mps), 1)} km/h` : `${fmt(mpsToMph(mps), 1)} mph`;
}

/** "6.42 km" / "850 m" (metric) · "3.99 mi" / "930 yd" (imperial). */
export function formatDistance(m: number | null, system: UnitSystem = "metric"): string {
  if (m === null) return "—";
  if (system === "metric")
    return m >= 1000 ? `${fmt(metersToKm(m), 2)} km` : `${fmt(Math.round(m), 0)} m`;
  return m >= 1609.344
    ? `${fmt(metersToMiles(m), 2)} mi`
    : `${fmt(Math.round(metersToYards(m)), 0)} yd`;
}

/** "1:32:05" or "32:05". */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "54%". */
export const formatPercent = (pct: number | null) => (pct === null ? "—" : `${Math.round(pct)}%`);
