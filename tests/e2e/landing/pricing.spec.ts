import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";
import { setChecked } from "../support/ui";

test.describe("pricing estimator", () => {
  test("sliders pick the plan, add branches, and follow the footer currency", async ({ page }) => {
    await openLanding(page, "/pricing");
    const estimator = page.getByRole("region", { name: "Estimate your monthly price" });
    const result = estimator.getByRole("group", { name: "Your monthly price" });
    const athletes = estimator.getByRole("slider", { name: "Athletes" });
    const branches = estimator.getByRole("slider", { name: "Branches" });

    await expect(result).toContainText("220 athletes · 2 branches");
    await expect(result).toContainText("Academy plan");

    // Keyboard on the slider: Home → the smallest academy fits Starter. English pages default to USD.
    await athletes.focus();
    await page.keyboard.press("Home");
    await branches.focus();
    await page.keyboard.press("Home");
    await expect(result).toContainText("Starter plan");
    await expect(result).toContainText(/Estimate: \$\d/);
    await expect(estimator).toContainText("Prices in USD");

    // More branches than a plan includes adds extra-branch charges.
    await page.keyboard.press("End");
    await expect(result).toContainText(/Extra branches: \d+ ×/);

    // The hint moves focus to the footer's currency picker; choosing AED re-prices the page.
    await declineConsent(page);
    await estimator.getByRole("link", { name: "change currency in the footer" }).click();
    const picker = page.locator("footer").getByRole("button", { name: /Currency/ });
    await expect(picker).toBeFocused();
    await picker.click();
    await page.getByRole("option", { name: /AED/ }).click();
    await expect(estimator).toContainText("Prices in AED");
    await expect(result).toContainText("Prices in UAE dirhams");

    // The choice is a site-wide preference: it survives a reload.
    await page.reload();
    await expect(page.getByRole("region", { name: "Estimate your monthly price" })).toContainText(
      "Prices in AED",
    );
  });

  test("billing period toggle switches the plan cards to annual", async ({ page }) => {
    await openLanding(page, "/pricing");
    const hero = page.getByRole("region", { name: "Pay for the academy you run" });
    await setChecked(hero.getByRole("radio", { name: /Annual/ }));
    await expect(hero.getByRole("status")).toContainText(/annual/i);
  });

  test("“Get an exact quote” carries the plan to the demo form", async ({ page }) => {
    await openLanding(page, "/pricing");
    await page.getByRole("link", { name: "Get an exact quote" }).click();
    await expect(page).toHaveURL(/\/demo\?plan=/);
    await expect(page.getByRole("button", { name: "Book my demo" })).toBeVisible();
  });
});
