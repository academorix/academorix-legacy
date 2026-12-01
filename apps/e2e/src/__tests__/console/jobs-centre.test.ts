import { expect, openConsole, test } from "../support/console-test";

/*
 * V2 — the jobs centre: the member's own running and recent imports, exports and bulk work, in a
 * drawer the shell mounts once (notifications/jobs-centre.tsx). It opens from the bell's "All
 * jobs" and from ⌘K ("jobs"). The list itself is the member's: either the empty state or the
 * running / finished groups, never someone else's work (the server answers per member).
 */

test.describe("the jobs centre", () => {
  test("opens from the notification bell's All jobs", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByRole("button", { name: /^Notifications/ }).click();
    const inbox = page.getByRole("dialog", { name: "Notifications" });
    await expect(inbox).toBeVisible();
    await inbox.getByRole("button", { name: "All jobs" }).click();

    // The inbox closes and the jobs centre takes its place.
    await expect(inbox).toBeHidden();
    const jobs = page.getByRole("dialog", { name: "Jobs" });
    await expect(jobs).toBeVisible();
    await expect(
      jobs.getByText("Imports, exports and bulk work you started.", { exact: false }),
    ).toBeVisible();
    // Loaded: the empty state, or the groups with the one-day note under them.
    await expect(
      jobs
        .getByText("No jobs in the last day")
        .or(jobs.getByText("Finished jobs and their files are kept for one day.")),
    ).toBeVisible();

    await jobs.getByRole("button", { name: "Close" }).first().click();
    await expect(jobs).toBeHidden();
  });

  test("opens from ⌘K", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByRole("button", { name: "Jump to a section (Command K)" }).first().click();
    const palette = page.getByRole("dialog").last();
    await expect(palette).toBeVisible();
    await page.keyboard.type("jobs");
    // "Jobs" is the first command for the word; Enter runs the highlighted one (as shell.test).
    await expect(palette.getByText("Jobs", { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Jobs" })).toBeVisible();
  });
});
