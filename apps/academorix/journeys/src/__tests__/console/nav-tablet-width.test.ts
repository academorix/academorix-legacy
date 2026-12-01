import { expect, test } from "../support/console-test";

/*
 * ACA-2374: from 640 to 767 px the rail is hidden and there is no phone bottom bar, so the top
 * bar's menu toggle must open the navigation (the rail in a sheet), and a page in it must open.
 */

test.describe("navigation at a tablet width (owner)", () => {
  test.use({ viewport: { width: 700, height: 900 } });

  test("700 px: the menu toggle opens the navigation and a page in it opens", async ({ page }) => {
    // Not openConsole: under 769 px the Sidebar root (the "Console navigation" aside) is hidden.
    // Start inside Schedule so its group is open in the rail (as matches.test does).
    await page.goto("/schedule/calendar");
    const toggle = page.getByTestId("top-bar").getByRole("button", { name: "Open navigation" });
    await expect(toggle).toBeVisible();
    await toggle.click();
    const sheet = page.getByTestId("rail-sheet");
    await expect(sheet).toBeVisible();
    // The rail's pages are tree rows, not links; "Matches" opens /schedule/matches.
    await sheet.getByRole("row", { name: "Matches", exact: true }).click();
    await expect(page).toHaveURL(/\/schedule\/matches$/);
    // Choosing a page closes the sheet.
    await expect(sheet).toBeHidden();
  });
});
