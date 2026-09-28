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
