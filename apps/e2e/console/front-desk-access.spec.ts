import { expect, openConsole, test } from "../support/console-test";

/*
 * Front desk (Hessa): settings and routes are gated by permission, not by role area. She has
 * the workspace but not `settings.tenant.view` or `finance.manage`, so Payments and Invoicing
 * aren't in her settings menu, a typed link shows the calm "no access" note, and no page
 * hammers an endpoint she can't read (the 2026-10-11 403 refetch loop).
 */

test.use({ persona: "frontDesk" });

test.describe("front desk access (Hessa)", () => {
  test("the settings menu has no Payments or Invoicing", async ({ page }) => {
    await openConsole(page, "/settings/general");
    const menu = page.getByRole("complementary", { name: "Settings" });
    await expect(menu.getByRole("link", { name: "General" })).toBeVisible();
    for (const hidden of [
      "Payments",
      "Invoicing & tax",
      "Languages",
      "Membership plans & discounts",
    ])
      await expect(menu.getByRole("link", { name: hidden, exact: true })).toHaveCount(0);
  });

  test("/settings/payments shows the no-access note", async ({ page }) => {
    await openConsole(page, "/settings/payments");
    const note = page.getByTestId("no-access");
    await expect(note).toBeVisible();
    await expect(note).toContainText("Your role can't see");
  });

  test("a denied read is asked for once, not in a loop", async ({ page }) => {
    let structure = 0;
    page.on("request", (r) => {
      if (new URL(r.url()).pathname.endsWith("/tenancy/structure")) structure += 1;
    });
    await openConsole(page, "/settings/general");
    await openConsole(page, "/settings/languages");
    await expect(page.getByTestId("no-access")).toBeVisible();
    await page.waitForTimeout(2_000);
    expect(structure).toBeLessThanOrEqual(2);
  });
});
