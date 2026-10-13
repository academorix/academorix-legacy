import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { choose, commitFlow, toast } from "../support/ui";

/*
 * Announcements (owner/staff). The send-announcement flow sends immediately
 * to the chosen audience; the fixture adapter's demo outbox records each send.
 */
test.describe("announcements (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("send an announcement to all active athletes and guardians", async ({ page }) => {
    await openConsole(page, "/communication/announcements/new");
    const flow = page.getByRole("dialog", { name: "New announcement" });

    await test.step("compose: title, body and the default audience", async () => {
      await flow.getByLabel("Title").fill("E2E: End-of-term schedule");
      await flow
        .getByRole("textbox", { name: /Message/ })
        .fill("Last session is on 15 December. Have a great break!");
      await expect(flow.getByRole("group", { name: "Recipients" })).toContainText(
        "All active athletes and guardians",
      );
      await flow.getByRole("button", { name: "Continue" }).click();
    });

    await test.step("review: shows the counts", async () => {
      await expect(flow.getByRole("region", { name: "Recipients" })).toContainText(/\d+ athletes/);
      await expect(flow.getByRole("region", { name: "Recipients" })).toContainText(/\d+ guardians/);
      await commitFlow(flow);
    });

    await expect(toast(page, "Announcement sent")).toBeVisible();
    await expect(flow).toBeHidden();
    // The demo outbox shows it.
    await page.getByRole("link", { name: "Outbox" }).click();
    const outbox = page.getByRole("grid", { name: "Outbox" });
    await expect(
      outbox.getByRole("row").filter({ hasText: "E2E: End-of-term schedule" }),
    ).toBeVisible();
  });

  test("send to a specific team", async ({ page }) => {
    await openConsole(page, "/communication/announcements/new");
    const flow = page.getByRole("dialog", { name: "New announcement" });

    await flow.getByLabel("Title").fill("E2E: Squad update");
    await flow
      .getByRole("textbox", { name: /Message/ })
      .fill("Training moved to 17:00 this Thursday.");
    await choose(page, flow.getByRole("button", { name: /Recipients/ }), "Choose teams");
    await choose(page, flow.getByRole("button", { name: /Team/ }), /^U10 Boys/);
    await flow.getByRole("button", { name: "Continue" }).click();
    await commitFlow(flow);

    await expect(toast(page, "Announcement sent")).toBeVisible();
  });

  test("schedule for later (demo mode sends immediately)", async ({ page }) => {
    await openConsole(page, "/communication/announcements/new");
    const flow = page.getByRole("dialog", { name: "New announcement" });

    await flow.getByLabel("Title").fill("E2E: Scheduled test");
    await flow.getByRole("textbox", { name: /Message/ }).fill("This was scheduled.");
    await flow.getByRole("button", { name: "Continue" }).click();

    // Schedule toggle (if present in the UI).
    const schedule = flow.getByRole("switch", { name: /Schedule for later/ });
    if (await schedule.isVisible()) {
      await schedule.click();
      // The fixture adapter would accept a future time, but for E2E we commit as-is.
    }

    await commitFlow(flow);
    await expect(toast(page, /sent|scheduled/)).toBeVisible();
  });
});
