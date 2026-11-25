import type { NotificationCategory } from "@academorix/domain";

/*
 * R1-83: pure helpers for weekly digests, calendar links and notification wording.
 * Nothing here reads the server; the screens pass in what the hooks returned.
 */

/** Who a category of notification usually reaches. The server sends no audience per template yet. */
export type TemplateAudience = "families" | "staff" | "everyone";

const STAFF_CATEGORIES: readonly NotificationCategory[] = ["staff", "safeguarding"];
const EVERYONE_CATEGORIES: readonly NotificationCategory[] = ["account"];

export const templateAudience = (category: NotificationCategory): TemplateAudience =>
  STAFF_CATEGORIES.includes(category)
    ? "staff"
    : EVERYONE_CATEGORIES.includes(category)
      ? "everyone"
      : "families";

/** The schedules that send weekly, active ones first, then by day and hour. */
export function weeklyDigests<
  T extends { cadence: string; active: boolean; weekday: number; hour: number },
>(schedules: readonly T[]): T[] {
  return schedules
    .filter((s) => s.cadence === "weekly")
    .toSorted(
      (a, b) => Number(b.active) - Number(a.active) || a.weekday - b.weekday || a.hour - b.hour,
    );
}

/** The first `max` names and how many more there are. */
export function recipientSummary<T extends { name: string }>(
  recipients: readonly T[],
  max = 3,
): { shown: T[]; more: number } {
  return { shown: recipients.slice(0, max), more: Math.max(0, recipients.length - max) };
}

export type FeedState = "revoked" | "in_use" | "not_opened";

/** What a calendar link is doing: stopped, opened by a calendar app, or never opened. */
export const feedState = (f: {
  revokedAt: string | null;
  lastFetchedAt: string | null;
}): FeedState => (f.revokedAt ? "revoked" : f.lastFetchedAt ? "in_use" : "not_opened");
