import type { OfferStatus } from "@academorix/domain";

/*
 * An offer's deadline in words: "in 2 days", "3 days ago", from the offer's own expiry and
 * today. Pure, so the list, the waitlist and the tests say the same thing.
 */

const DAY_MS = 86_400_000;

export type DeadlinePhase = "open" | "today" | "expired" | "closed";

/** Whole calendar days from `now` to the deadline (negative once passed). */
export function daysUntil(expiresAt: string, now: Date): number {
  const a = new Date(expiresAt);
  const startOf = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((startOf(a) - startOf(now)) / DAY_MS);
}

/** Where an offer stands: still open, its last day, past its date, or already answered or withdrawn. */
export function deadlinePhase(state: OfferStatus, expiresAt: string, now: Date): DeadlinePhase {
  if (state === "expired") return "expired";
  if (state !== "sent") return "closed";
  const d = daysUntil(expiresAt, now);
  return d < 0 ? "expired" : d === 0 ? "today" : "open";
}

/** "tomorrow", "in 3 days", "2 days ago" in the person's language. */
export function deadlineWords(expiresAt: string, now: Date, locale: string): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return rtf.format(daysUntil(expiresAt, now), "day");
}
