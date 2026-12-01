import { useMemo } from "react";

import { sizeParts } from "./file-upload.function";
import { useI18n } from "../components/i18n/i18n";

/*
 * The few date and number shapes Oversight shows, all through the shared i18n formatters (so the
 * authority's time zone, the language and Western digits apply everywhere).
 */
export function useFmt() {
  const { format } = useI18n();
  return useMemo(
    () => ({
      n: (value: number) => format.number(value),
      /** A rate per thousand, always with one decimal: 23 → "23.0". */
      per: (value: number) =>
        format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      /** A whole percentage: 92 → "92%". One decimal is kept when the figure has one. */
      pct: (value: number) =>
        format.percent(value / 100, { maximumFractionDigits: Number.isInteger(value) ? 0 : 1 }),
      /** "6 Dec" */
      day: (iso: string) => format.date(iso, { day: "numeric", month: "short" }),
      /** "6 Dec 2026" */
      date: (iso: string) => format.date(iso, { day: "numeric", month: "short", year: "numeric" }),
      /** "Saturday 14 Nov 2026" */
      longDate: (iso: string) =>
        format.date(iso, { weekday: "long", day: "numeric", month: "short", year: "numeric" }),
      /** "Nov" */
      month: (iso: string) => format.date(iso, { month: "short" }),
      /** "Nov 2026" */
      monthYear: (iso: string) => format.date(iso, { month: "short", year: "numeric" }),
      /** A change between two figures with its sign: +3, −2, 0 (a true minus sign). */
      change: (from: number, to: number) => {
        const d = to - from;
        return `${d > 0 ? "+" : d < 0 ? "\u2212" : ""}${format.number(Math.abs(d))}`;
      },
      /** "16:40" */
      time: (iso: string) =>
        // The shared formatter defaults to `timeStyle`, which cannot be mixed with parts.
        format.time(iso, {
          timeStyle: undefined,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }),
      /** "2 minutes ago", measured against the server's clock. */
      ago: (iso: string, now: string) => format.relative(iso, new Date(now)),
      list: (items: readonly string[]) => format.list(items),
      /** A file's size: "820 byte", "340 kB", "12 MB" (the language's own unit word, Latin digits). */
      size: (bytes: number) => {
        const { value, unit } = sizeParts(bytes);
        return format.number(value, {
          style: "unit",
          unit,
          unitDisplay: "short",
          maximumFractionDigits: 1,
        });
      },
    }),
    [format],
  );
}

/** True when two instants fall on the same calendar day of the same offset (ISO strings). */
export const sameDay = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10);
