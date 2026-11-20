import type { Page } from "@playwright/test";

/**
 * Monday 28 September 2026, 09:00 academy time (Asia/Dubai). The fixture world is generated
 * relative to "now", so journeys that depend on dates (the schedule grid, what is still
 * editable) pin the clock before the first load. Time keeps flowing from there.
 */
export const FIXED_NOW = new Date("2026-09-28T05:00:00Z");

export async function pinClock(page: Page, at: Date = FIXED_NOW) {
  await page.clock.install({ time: at });
}

/**
 * The seed's week. The demo world is built relative to the server's "now" (eight weeks back, four
 * ahead, weekly slots by weekday), so a journey that reads a calendar week must pin the client
 * clock to the same world, not to the date it was written on (`FIXED_NOW`). A session that has
 * already happened is completed and can't be moved, so the week is the next one: `seedMonday` is
 * the Monday 09:00 (Asia/Dubai) after `now`, whose sessions are all still to come, and
 * `seedDay(n)` is the ISO date n days after it.
 */
const DUBAI_MS = 4 * 3_600_000;

export function seedMonday(now: Date = new Date()): Date {
  const dubai = new Date(now.getTime() + DUBAI_MS);
  const untilMonday = 7 - ((dubai.getUTCDay() + 6) % 7);
  const midnight = Date.UTC(
    dubai.getUTCFullYear(),
    dubai.getUTCMonth(),
    dubai.getUTCDate() + untilMonday,
  );
  return new Date(midnight + 9 * 3_600_000 - DUBAI_MS);
}

export function seedDay(offset: number, now: Date = new Date()): string {
  return new Date(seedMonday(now).getTime() + DUBAI_MS + offset * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Pins the clock to the seed's next Monday morning. */
export async function pinSeedWeek(page: Page) {
  await page.clock.install({ time: seedMonday() });
}
