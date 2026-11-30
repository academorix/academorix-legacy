import { dubaiClock, dubaiDay, toDubaiInput } from "./values.function.ts";

/*
 * "Today 14:05" / "Yesterday 17:25" / "13 Nov 11:03" in Dubai time (the boards' own way of
 * writing a moment on the Website screens). Pure: the words "today" and "yesterday" come in as
 * arguments, so a screen passes its translations.
 */

export type DayKind = "today" | "yesterday" | "earlier" | "future";

const dayNumber = (isoDate: string): number => {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000;
};

/** Where a moment sits relative to `now`, counting Dubai calendar days. */
export function dayKind(iso: string, now: Date = new Date()): DayKind {
  const a = toDubaiInput(iso).slice(0, 10);
  const b = toDubaiInput(now.toISOString()).slice(0, 10);
  if (!a || !b) return "earlier";
  const diff = dayNumber(b) - dayNumber(a);
  if (diff === 0) return "today";
  if (diff === 1) return "yesterday";
  return diff < 0 ? "future" : "earlier";
}

export interface WhenWords {
  today: string;
  yesterday: string;
}

/** "Today 14:05", "Yesterday 17:25", "13 Nov 11:03". */
export function whenText(
  iso: string | null | undefined,
  locale: string,
  words: WhenWords,
  now: Date = new Date(),
): string {
  if (!iso) return "—";
  const clock = dubaiClock(iso, locale);
  const kind = dayKind(iso, now);
  if (kind === "today") return `${words.today} ${clock}`;
  if (kind === "yesterday") return `${words.yesterday} ${clock}`;
  return `${dubaiDay(iso, locale)} ${clock}`;
}

/** The day half only: "Today", "Yesterday", "13 Nov". */
export function whenDay(
  iso: string | null | undefined,
  locale: string,
  words: WhenWords,
  now: Date = new Date(),
): string {
  if (!iso) return "—";
  const kind = dayKind(iso, now);
  if (kind === "today") return words.today;
  if (kind === "yesterday") return words.yesterday;
  return dubaiDay(iso, locale);
}
