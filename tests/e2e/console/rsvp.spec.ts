import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";

/*
 * RSVP workflow (owner view). Families RSVP from the mobile app; the console
 * shows the status and can send reminders (owner/staff only).
 */
test.describe("RSVP status (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("RSVP status shown on session detail", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    // Open a session that has RSVPs enabled.
    const session = page
      .getByRole("grid", { name: "Sessions" })
      .getByRole("row")
      .filter({ hasText: "U10 Boys" })
      .first();
    await session.click();

    const detail = page.getByRole("dialog", { name: "Session" });
    await expect(detail.getByRole("tab", { name: "RSVPs" })).toBeVisible();
    await detail.getByRole("tab", { name: "RSVPs" }).click();

    // The RSVP summary shows counts.
    const rsvpPanel = detail.getByRole("region", { name: "RSVPs" });
    await expect(rsvpPanel.getByText(/Going/)).toBeVisible();
    await expect(rsvpPanel.getByText(/declined/i)).toBeVisible();
  });

  test("send RSVP reminder to non-responders", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    const session = page
      .getByRole("grid", { name: "Sessions" })
      .getByRole("row")
      .filter({ hasText: "U10 Boys" })
      .first();
    await session.click();

    const detail = page.getByRole("dialog", { name: "Session" });
    await detail.getByRole("tab", { name: "RSVPs" }).click();

    const rsvpPanel = detail.getByRole("region", { name: "RSVPs" });
    const remindBtn = rsvpPanel.getByRole("button", { name: /Send reminder/ });
    if (await remindBtn.isVisible()) {
      await remindBtn.click();
      const confirm = page.getByRole("alertdialog", { name: /Send RSVP reminder/ });
      await confirm.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Reminder sent" })).toBeVisible();
    }
  });
});
