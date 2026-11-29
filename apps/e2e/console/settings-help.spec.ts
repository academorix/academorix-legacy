import { expect, openConsole, test } from "../support/console-test";

/*
 * ACA-2373: a settings page header's "Learn more" opens the page help drawer, inside the
 * settings window (over the dialog, which stays open) and on a settings page that lives in
 * another area (a full page). It never only adds "#" to the address.
 */

test.describe("settings: Learn more opens the page help (owner)", () => {
  test("in the settings window, over the window", async ({ page }) => {
    await openConsole(page, "/settings/general");
    const window = page.getByTestId("settings-window");
    await expect(window).toBeVisible();
    const before = page.url();
    await window
      .getByTestId("settings-window-body")
      .getByRole("button", { name: "Learn more", exact: true })
      .first()
      .click();
    const close = page.getByRole("button", { name: "Close help" });
    await expect(close).toBeVisible();
    // The help drawer is on top and usable; the window is still open behind it.
    await expect(page).toHaveURL(before);
    expect(page.url()).not.toContain("#");
    await close.click();
    await expect(close).toBeHidden();
    await expect(window).toBeVisible();
  });

  test("on a settings page outside the window (booking policies)", async ({ page }) => {
    await openConsole(page, "/finance/booking-policies");
    await expect(page.getByTestId("settings-window")).toHaveCount(0);
    const before = page.url();
    await page
      .getByRole("main")
      .getByRole("button", { name: "Learn more", exact: true })
      .first()
      .click();
    const close = page.getByRole("button", { name: "Close help" });
    await expect(close).toBeVisible();
    await expect(page).toHaveURL(before);
    await close.click();
    await expect(close).toBeHidden();
  });
});
