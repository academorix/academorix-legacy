import { expect, openConsole, test } from "../support/console-test";

test.describe("console platform (owner) — spec 051", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Language lives in the header", async ({ page }) => {
    await openConsole(page, "/");
    // Language menu is visible in the header at desktop width
    const languageMenu = page.getByTestId("language-menu");
    await expect(languageMenu).toBeVisible();
    // Open it and choose Arabic
    await languageMenu.click();
    const arabicOption = page.getByRole("menuitem", { name: "العربية" });
    await expect(arabicOption).toBeVisible();
    await arabicOption.click();
    // Expect RTL direction
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // Open the account menu and expect no language items there
    await page.getByRole("button", { name: /^Account: / }).click();
    const accountMenu = page.getByRole("menu", { name: "Account" });
    await expect(accountMenu).toBeVisible();
    await expect(accountMenu.getByRole("menuitem", { name: "العربية" })).toHaveCount(0);
    await expect(accountMenu.getByRole("menuitem", { name: "English" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // Switch back to English
    await languageMenu.click();
    await page.getByRole("menuitem", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });

  test("Preferences persist", async ({ page }) => {
    await openConsole(page, "/");
    // Open account menu
    await page.getByRole("button", { name: /^Account: / }).click();
    await page.getByRole("menuitem", { name: "Preferences" }).click();
    const dialog = page.getByTestId("preferences-dialog");
    await expect(dialog).toBeVisible();
    // Choose "Dense" in the Density radio group
    const densityRadio = dialog.getByRole("radiogroup", { name: "Density" });
    await densityRadio.getByRole("radio", { name: "Dense" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "dense");
    // Close and reload
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-density", "dense");
    // Set it back to "Comfortable"
    await page.getByRole("button", { name: /^Account: / }).click();
    await page.getByRole("menuitem", { name: "Preferences" }).click();
    await expect(dialog).toBeVisible();
    const densityRadioAgain = dialog.getByRole("radiogroup", { name: "Density" });
    await densityRadioAgain.getByRole("radio", { name: "Comfortable" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "comfortable");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("Sidebar collapse persists", async ({ page }) => {
    await openConsole(page, "/");
    const sidebarToggle = page.getByTestId("sidebar-toggle");
    await expect(sidebarToggle).toBeVisible();
    // Click and expect aria-pressed="false"
    await sidebarToggle.click();
    await expect(sidebarToggle).toHaveAttribute("aria-pressed", "false");
    // Reload and expect it to still be "false"
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    await expect(sidebarToggle).toHaveAttribute("aria-pressed", "false");
    // Press Meta+B (or Control+B) and expect aria-pressed="true"
    const isMac = process.platform === "darwin";
    await page.keyboard.press(isMac ? "Meta+B" : "Control+B");
    await expect(sidebarToggle).toHaveAttribute("aria-pressed", "true");
  });

  test("Breadcrumbs", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    const breadcrumbs = page.getByRole("navigation", { name: "Breadcrumbs" });
    await expect(breadcrumbs).toBeVisible();
    await expect(breadcrumbs.getByText("People")).toBeVisible();
    await expect(breadcrumbs.getByText("Athletes")).toBeVisible();
  });

  test("⌘K groups", async ({ page }) => {
    await openConsole(page, "/");
    // Open with ControlOrMeta+K
    const isMac = process.platform === "darwin";
    await page.keyboard.press(isMac ? "Meta+K" : "Control+K");
    const palette = page.getByRole("dialog").last();
    await expect(palette).toBeVisible();
    // Expect group headings "Create" and "Commands"
    await expect(palette.getByRole("group", { name: "Create" })).toBeVisible();
    await expect(palette.getByRole("group", { name: "Commands" })).toBeVisible();
    // Expect an option "New athlete"
    await expect(palette.getByRole("option", { name: "New athlete" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    // Navigate to /teams first
    await page.getByRole("link", { name: "Teams" }).click();
    await expect(page).toHaveURL(/\/teams$/);
    // Reopen ⌘K and expect a "Recent" group containing "Teams"
    await page.keyboard.press(isMac ? "Meta+K" : "Control+K");
    await expect(palette).toBeVisible();
    const recentGroup = palette.getByRole("group", { name: "Recent" });
    await expect(recentGroup).toBeVisible();
    await expect(recentGroup.getByRole("option", { name: "Teams" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    // Choosing "New athlete" goes to /athletes/new
    await page.keyboard.press(isMac ? "Meta+K" : "Control+K");
    await expect(palette).toBeVisible();
    await palette.getByRole("option", { name: "New athlete" }).click();
    await expect(page).toHaveURL(/\/people\/athletes\/new$/);
  });

  test("Shortcuts", async ({ page }) => {
    await openConsole(page, "/");
    // Focus on the body (overview)
    await page.locator("body").click();
    // Press "?" and expect the shortcuts sheet
    await page.keyboard.press("?");
    const shortcutsSheet = page.getByTestId("shortcuts-sheet");
    await expect(shortcutsSheet).toBeVisible();
    // Expect "Open the command center"
    await expect(shortcutsSheet.getByText("Open the command center")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(shortcutsSheet).toBeHidden();
  });

  test("Table page size", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
    // Click table-page-size
    const pageSizeButton = page.getByTestId("table-page-size");
    await expect(pageSizeButton).toBeVisible();
    await pageSizeButton.click();
    // Choose "50"
    const option50 = page.getByRole("menuitem", { name: "50" });
    await expect(option50).toBeVisible();
    await option50.click();
    // Expect the button text to contain "50"
    await expect(pageSizeButton).toContainText("50");
    // Reload; it still contains "50" (remembered per table)
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    await expect(pageSizeButton).toContainText("50");
    // Set it back to "20"
    await pageSizeButton.click();
    const option20 = page.getByRole("menuitem", { name: "20" });
    await expect(option20).toBeVisible();
    await option20.click();
    await expect(pageSizeButton).toContainText("20");
  });
});
