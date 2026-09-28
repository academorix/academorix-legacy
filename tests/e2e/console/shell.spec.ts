import { expect, openConsole, test } from "../support/fixtures";

test.describe("console shell (owner)", () => {
  test("the notification bell opens its inbox", async ({ page }) => {
    await openConsole(page, "/");
    const bell = page.getByRole("button", { name: /^Notifications/ });
    await expect(bell).toHaveCount(1); // one control, not a button inside a button
    await bell.click();
    await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Notifications" })).toBeHidden();
  });

  test("⌘K jumps to a section", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByRole("button", { name: "Jump to a section (Command K)" }).click();
    const palette = page.getByRole("dialog").last();
    await expect(palette).toBeVisible();
    await page.keyboard.type("Wallets");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/wallets$/);
    await expect(page.getByRole("heading", { name: "Wallets", level: 1 })).toBeVisible();
  });
});
