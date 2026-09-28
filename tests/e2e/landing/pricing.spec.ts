import { expect, test } from "@playwright/test";

import { openLanding } from "../support/landing";
import { setChecked } from "../support/ui";

test.describe("pricing estimator", () => {
  test("sliders pick the plan, add branches, and follow currency", async ({ page }) => {
    await openLanding(page, "/pricing");
    const estimator = page.getByRole("region", { name: "Estimate your monthly price" });
    const result = estimator.getByRole("group", { name: "Your monthly price" });
    const athletes = estimator.getByRole("slider", { name: "Athletes" });
    const branches = estimator.getByRole("slider", { name: "Branches" });

    await expect(result).toContainText("220 athletes · 2 branches");
    await expect(result).toContainText("Academy plan");

    // Keyboard on the slider: Home → the smallest academy fits Starter.
    await athletes.focus();
    await page.keyboard.press("Home");
    await branches.focus();
    await page.keyboard.press("Home");
    await expect(result).toContainText("Starter plan");
    await expect(result).toContainText(/Estimate: AED\s750\s*\/\s*month/);

    // More branches than a plan includes adds extra-branch charges.
    await page.keyboard.press("End");
    await expect(result).toContainText(/Extra branches: \d+ ×/);
    await expect(result).not.toContainText(/Estimated total\s*AED\s750(?!\d)/);

    // Currency switch re-prices.
    await setChecked(estimator.getByRole("radio", { name: "USD, Other regions" }));
    await expect(result).toContainText("Prices in US dollars");
    await expect(result).toContainText(/Estimate: \$\d/);
  });

  test("billing period toggle switches the plan cards to annual", async ({ page }) => {
    await openLanding(page, "/pricing");
    const hero = page.getByRole("region", { name: "Pay for the academy you run" });
    await setChecked(hero.getByRole("radio", { name: /Annual/ }));
    await expect(hero.getByRole("status")).toContainText("annual");
  });

  test("“Get an exact quote” carries the plan to the demo form", async ({ page }) => {
    await openLanding(page, "/pricing");
    await page.getByRole("link", { name: "Get an exact quote" }).click();
    await expect(page).toHaveURL(/\/demo\?plan=/);
    await expect(page.getByRole("button", { name: "Book my demo" })).toBeVisible();
  });
});
