import type { WeekStart } from "@/components/platform/preferences-model";

/*
 * Pure helpers for the calendar's first column. The Pro agenda reads its week start from
 * the react-aria locale, so a chosen day is carried as the Unicode `fw` extension
 * (`en-US-u-fw-sat`); with no choice the language's own region decides.
 */

export type WeekDay = Exclude<WeekStart, "auto">;

/** `base` with the first day of the week set; `base` itself when nothing is chosen. */
export function weekStartLocale(base: string, day: WeekDay | null): string {
  if (!day) return base;
  const [main, ext = ""] = base.split("-u-");
  const kept = ext.split("-").reduce<string[]>((acc, part, i, all) => {
    // Drop an existing `fw-<day>` pair, keep every other keyword.
    if (part === "fw") return acc;
    if (i > 0 && all[i - 1] === "fw") return acc;
    if (part) acc.push(part);
    return acc;
  }, []);
  return `${main}-u-${["fw-" + day, ...kept].join("-")}`;
}

/** Days to read before the visible week so any first day is covered (Sat-first needs two). */
export const WEEK_PAD_DAYS = 2;
export const WEEK_RANGE_DAYS = 7 + WEEK_PAD_DAYS * 2;
