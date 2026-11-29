import type { Locator, Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";
import { pinSeedWeek, seedDay } from "../support/clock";
import { choose, pickMany, picker, toast } from "../support/ui";

/*
 * Schedule (HeroUI Pro Agenda). Session bodies carry `data-session-id` and the grid exposes
 * `data-date` columns with `data-slot-index` half-hour slots from 06:00 — the only non-role
 * hooks, because the calendar grid has no accessible cells to target a drop by.
 */
/** "Tue 29 Sept": how the console writes a calendar day (en-GB), for the seed week's day n. */
const label = (n: number) =>
  new Date(`${seedDay(n)}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
/** "Thu, Nov 19": how the move dialog writes a day (en-US), for the seed week's day n. */
const dialogDay = (n: number) =>
  new Date(`${seedDay(n)}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const day = (page: Page, iso: string) =>
  page.locator(`[data-slot="agenda-day-column"][data-date="${iso}"]`);
/** Half-hour slot index for a wall-clock HH:MM (the grid starts at 06:00). */
const slotAt = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return (h - 6) * 2 + (m >= 30 ? 1 : 0);
};

async function dragSession(page: Page, session: Locator, toDate: string, toTime: string) {
  await session.scrollIntoViewIfNeeded();
  const from = (await session.boundingBox())!;
  // Grab 10px below the session's top edge and release 10px below the slot's top edge, so
  // the session's new start lands exactly on the slot.
  await page.mouse.move(from.x + from.width / 2, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + 40, { steps: 5 });
  const slot = day(page, toDate).locator(`[data-slot-index="${slotAt(toTime)}"]`);
  const to = (await slot.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + 10, { steps: 10 });
}

test.describe("schedule (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinSeedWeek(page);
  });

  test("create a one-off session through the 8-step flow", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    await page.getByRole("button", { name: "New session" }).click();
    const flow = page.getByRole("dialog", { name: "New session" });

    await choose(page, flow.getByRole("button", { name: /Team\*$/ }), /^U10 Boys/);
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByRole("textbox", { name: /Title/ }).fill("E2E extra session");
    await flow.getByRole("button", { name: "Continue" }).click();
    await pickMany(page, picker(flow, /Venue \/ resource\*?$/), ["Pitch 1 · holds 22"]);
    await flow.getByRole("button", { name: "Continue" }).click();
    await pickMany(page, picker(flow, /Coaches\*?$/), [/^Daniel Costa/]);
    await flow.getByRole("button", { name: "Continue" }).click();
    // Every field carries a help button named "About <label>" beside its select: the select is the one whose name
    // does not start with "About".
    await choose(
      page,
      flow.getByRole("button", { name: /^(?!About ).*Repeats/ }),
      "Doesn't repeat",
    );
    await choose(page, flow.getByRole("button", { name: /^(?!About ).*Starts/ }), "10:00");
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByRole("button", { name: "Continue" }).click(); // RSVP defaults

    // Check: warnings are shown, not blocking.
    const sessions = flow.getByRole("list", { name: "Sessions to create" });
    await expect(sessions).toContainText(`${label(1)} · 10:00 – 11:30`);
    await expect(sessions.getByRole("list", { name: "Conflicts" })).toContainText("Below ratio");
    await flow.getByRole("button", { name: "Continue" }).click();

    await expect(flow.getByRole("region", { name: "Venue" })).toContainText("Pitch 1");
    await flow.getByRole("button", { name: "Create sessions" }).click();
    await expect(toast(page, "1 session created")).toBeVisible();
    await expect(flow).toBeHidden();
    await expect(
      day(page, seedDay(1)).locator("[data-session-id]").filter({ hasText: "10:00" }),
    ).toBeVisible();
  });

  test("drag onto a clash previews the conflict and cannot be committed", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    const session = day(page, seedDay(0))
      .locator("[data-session-id]")
      .filter({ hasText: "U10 Boys" })
      .first();
    await expect(session).toBeVisible();

    await dragSession(page, session, seedDay(2), "16:00");
    // The chip that follows the pointer explains the block before the drop.
    await expect(page.getByRole("status").filter({ hasText: "Can't drop here" })).toContainText(
      /is booked \d{2}:\d{2}–\d{2}:\d{2} by U10 Boys/,
    );
    await page.mouse.up();

    const dialog = page.getByRole("alertdialog", { name: "Move session" });
    await expect(dialog.getByRole("list", { name: "Conflicts" })).toContainText("Blocks:");
    await expect(dialog.getByRole("button", { name: "Can't move here" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Keep as is" }).click();
    await expect(dialog).toBeHidden();
  });

  test("drag onto a free slot moves the session", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    const session = day(page, seedDay(0))
      .locator("[data-session-id]")
      .filter({ hasText: "U10 Boys" })
      .first();
    await expect(session).toBeVisible();
    await dragSession(page, session, seedDay(3), "08:00");
    await page.mouse.up();

    const dialog = page.getByRole("alertdialog", { name: "Move session" });
    // The old → new pair is <FromTo>: an isolated pair with a mirroring arrow icon ("to").
    await expect(dialog.getByRole("img", { name: "to" })).toBeVisible();
    await expect(dialog).toContainText(new RegExp(`${dialogDay(3)} 8:00`));
    // The seed's sessions are one-offs (no series), so there is no scope to choose: the "this /
    // following / all" radios belong to a series occurrence only.
    await expect(dialog.getByRole("radio")).toHaveCount(0);
    const commit = dialog.getByRole("button", { name: /^Move( anyway)?$/ });
    await expect(commit).toBeEnabled();
    await commit.click();
    await expect(toast(page, /Session moved|sessions updated/)).toBeVisible();
    await expect(
      day(page, seedDay(3)).locator("[data-session-id]").filter({ hasText: "U10 Boys" }),
    ).toContainText(/(^|\D)0?8:00/);
  });

  test("map view lists sessions per venue", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    // View switches are ViewSegment (a single-selection toggle group → radios).
    await page.getByRole("radio", { name: "Map" }).click();
    await expect(page.getByRole("radio", { name: "Map" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("region", { name: "Map" })).toBeVisible();
    await expect(
      page.getByRole("img", { name: /Downtown Sports Park, \d+ sessions/ }),
    ).toBeVisible();
    const venue = page.getByRole("region", { name: "Sessions at Downtown Sports Park" });
    await expect(venue.getByRole("heading", { name: "Downtown Sports Park" })).toBeVisible();
    await expect(
      venue.getByRole("button", { name: new RegExp(`U10 Boys ${label(0)}`) }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
  });
});
