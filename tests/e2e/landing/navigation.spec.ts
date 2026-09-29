import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

test.describe("landing navigation", () => {
  test("mega menu works from the keyboard", async ({ page }) => {
    await openLanding(page, "/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const product = nav.getByRole("button", { name: "Product" });
    await expect(product).toHaveAttribute("aria-expanded", "false");

    await product.focus();
    await page.keyboard.press("Enter");
    await expect(product).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator(`#${await product.getAttribute("aria-controls")}`);
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link", { name: /Scheduling & attendance/ })).toBeVisible();

    // Tab moves into the open panel.
    await page.keyboard.press("Tab");
    await expect(panel.locator(":focus")).toHaveCount(1);

    // Escape closes and returns focus to the trigger.
    await page.keyboard.press("Escape");
    await expect(product).toHaveAttribute("aria-expanded", "false");
    await expect(product).toBeFocused();

    // Another trigger opens its own panel; only one is open at a time.
    const solutions = nav.getByRole("button", { name: "Solutions" });
    await solutions.focus();
    await page.keyboard.press("Enter");
    await expect(solutions).toHaveAttribute("aria-expanded", "true");
    await expect(product).toHaveAttribute("aria-expanded", "false");
  });

  test("a mega-menu link navigates", async ({ page }) => {
    await openLanding(page, "/");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Product" })
      .click();
    await page.getByRole("link", { name: /^Platform overview/ }).click();
    await expect(page).toHaveURL(/\/features$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("/ar renders right-to-left in Arabic", async ({ page }) => {
    await openLanding(page, "/");
    // Answer the consent card first (it sits bottom-start, clear of the footer pickers).
    await declineConsent(page);
    await page
      .locator("footer")
      .getByRole("button", { name: /Language/ })
      .click();
    await page.getByRole("option", { name: "العربية" }).click();
    await expect(page).toHaveURL(/\/ar$/);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", /^ar/);
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
    // The footer language picker offers English again.
    await declineConsent(page);
    await page
      .locator("footer")
      .getByRole("button", { name: /اللغة/ })
      .click();
    await expect(page.getByRole("option", { name: "English" })).toBeVisible();
  });

  test("/ar/pricing keeps the section in Arabic", async ({ page }) => {
    await openLanding(page, "/ar/pricing");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
  });

  test("the footer's Privacy choices reopens the consent preferences", async ({ page }) => {
    await openLanding(page, "/");
    const card = page.locator("[data-consent-banner]");
    await expect(card.getByRole("button", { name: "Accept all" })).toBeVisible();
    await declineConsent(page);
    await expect(card).toHaveCount(0);
    const reopen = page.locator("footer").getByRole("button", { name: "Privacy choices" });
    await reopen.click();
    const prefs = page.getByRole("dialog", { name: "Privacy preferences" });
    await expect(prefs).toBeVisible();
    await expect(prefs.getByRole("switch", { name: /^Analytics/ })).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(reopen).toBeFocused();
  });
});
