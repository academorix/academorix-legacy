/**
 * Display conversion for Footbar metrics — mirrors `packages/footbar/src/units.ts` (metric
 * only) so the app doesn't take that package as a dependency. Storage and the API stay SI
 * (m, s, m/s); only screens convert.
 */

export const mpsToKmh = (mps: number) => mps * 3.6;
export const metersToKm = (m: number) => m / 1000;

const fmt = (n: number, digits: number) =>
  n.toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });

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

/** Spoken form of a duration for screen readers: "1 hour 32 minutes". */
export function spokenDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} minutes`;
  return `${h} hour${h === 1 ? "" : "s"}${m ? ` ${m} minutes` : ""}`;
}
