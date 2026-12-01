/**
 * Display conversion for Footbar metrics — mirrors `packages/shared/integrations/footbar/src/core/epts/units.ts` (metric
 * only) so the app doesn't take that package as a dependency. Storage and the API stay SI
 * (m, s, m/s); only screens convert.
 */

import { formatNumber, tr } from "@/src/functions/format.function";

export const mpsToKmh = (mps: number) => mps * 3.6;
export const metersToKm = (m: number) => m / 1000;

const fmt = (n: number, digits: number) =>
  formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** "30.2 km/h". */
export function formatSpeed(mps: number | null | undefined): string {
  if (mps === null || mps === undefined) return "—";
  return tr("mobile.units.kmh", { n: fmt(mpsToKmh(mps), 1) });
}

/** The speed number alone, for a tile that shows the unit elsewhere: "30.2". */
export function formatSpeedValue(mps: number | null | undefined): string {
  if (mps === null || mps === undefined) return "—";
  return fmt(mpsToKmh(mps), 1);
}

/** "6.42 km" / "850 m". */
export function formatDistance(m: number | null | undefined): string {
  if (m === null || m === undefined) return "—";
  return m >= 1000
    ? tr("mobile.units.km", { n: fmt(metersToKm(m), 2) })
    : tr("mobile.units.m", { n: fmt(Math.round(m), 0) });
}

/** "1:32:05" or "32:05". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => formatNumber(n, { minimumIntegerDigits: 2, useGrouping: false });
  const num = (n: number) => formatNumber(n, { useGrouping: false });
  return h > 0 ? `${num(h)}:${two(m)}:${two(s % 60)}` : `${num(m)}:${two(s % 60)}`;
}

/** "54%". */
export const formatPercent = (pct: number | null | undefined) =>
  pct === null || pct === undefined ? "—" : `${formatNumber(Math.round(pct))}%`;

/** Spoken form of a duration for screen readers: "1 hour 32 minutes". */
export function spokenDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return tr("mobile.units.spokenMinutes", { n: m });
  const hours = tr("mobile.units.spokenHours", { n: h });
  return m
    ? tr("mobile.units.spokenHoursMinutes", {
        hours,
        minutes: tr("mobile.units.spokenMinutes", { n: m }),
      })
    : hours;
}
