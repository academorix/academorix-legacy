import { expect, openConsole, test } from "../support/console-test";
import { setChecked, toast } from "../support/ui";

/*
 * RSVP workflow (owner view). Families RSVP from the mobile app; the console shows the counts
 * on a session and chases the families who haven't answered (a bulk action on the matches list).
 * No pinned clock: the matches list measures "upcoming" against the browser's clock, and the
 * demo world is built around the real date.
 */
test.describe("RSVP status (owner)", () => {
  test("RSVP status shown on session detail", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    // A U10 Boys training of this week (the seed has two a week).
    const session = page
      .locator('[data-slot="agenda-day-column"] [data-session-id]')
      .filter({ hasText: "U10 Boys" })
      .first();
    // The get-started tip card sits over the top of the calendar: put it away first.
    const tips = page.getByTestId("get-started-card");
    if (await tips.isVisible()) await tips.getByRole("button", { name: "Dismiss" }).click();
    await expect(tips).toBeHidden();
    await session.scrollIntoViewIfNeeded();
    await session.click();

    // The session panel states who is coming: "N going · N not · N waiting". On a desktop window it
    // is the docked "Session details" panel (a sheet only on a phone), so it is found by its name.
    const detail = page.getByRole("complementary", { name: "Session details" });
    await expect(detail.getByText("RSVPs", { exact: true })).toBeVisible();
    await expect(detail.getByText(/\d+ going · \d+ not · \d+ waiting/)).toBeVisible();
  });

  test("send RSVP reminder to non-responders", async ({ page }) => {
    await openConsole(page, "/schedule/matches");
    const grid = page.getByRole("grid", { name: "Matches" });
    // An upcoming match with families still to answer.
    const row = grid
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader") })
      .filter({ has: page.getByRole("gridcell", { name: /\b[1-9]\d* awaiting/ }) })
      .first();
    await expect(row).toBeVisible();
    await setChecked(row.getByRole("checkbox"));

    await page.getByRole("button", { name: "Chase RSVPs" }).click();
    const confirm = page.getByRole("alertdialog", { name: /^Chase RSVPs: 1 selected row\?/ });
    await confirm.getByRole("button", { name: "Chase RSVPs" }).click();
    await expect(toast(page, "RSVP reminders sent for 1 match")).toBeVisible();
  });
});
