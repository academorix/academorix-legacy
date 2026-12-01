import { storageStatePath } from "../support/personas";
import { expect, openConsole, test } from "../support/console-test";

/*
 * R1-107 (ACA-921): Organization → Billing and Organization → Map, in light and dark. The dev seed
 * makes Reem Aziz (the owner persona) the owner of "Horizon Sports Group", which holds Elite Sports
 * Academy and Ace Tennis Club (services/platform/tenancy/src/database/seeders/dev-seed-organization.seeder.ts), so both pages
 * answer with the organization's own data. The front desk is no member of the organization: the
 * server refuses it and the pages say who they are for, never a retry.
 *
 * Needs `encore run` + the dev seed (see playwright.config.ts). Run:
 *   pnpm --filter @academorix/e2e exec playwright test console/organization-billing-map.spec.ts --project=console
 */

const modes = ["light", "dark"] as const;

for (const mode of modes) {
  test.describe(`organization pages (owner, ${mode})`, () => {
    test.use({ viewport: { width: 1440, height: 900 }, colorScheme: mode });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((m) => {
        try {
          window.localStorage.setItem("academorix.console.theme", m);
          window.localStorage.setItem(
            "academorix.appearance",
            JSON.stringify({ mode: m, preset: "academy", textSize: "md" }),
          );
        } catch {
          /* storage blocked: the class assertion below fails loudly */
        }
      }, mode);
    });

    test("billing: usage against the plan, the quote for one more academy, the invoices", async ({
      page,
    }) => {
      await openConsole(page, "/settings/organization/billing");
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${mode}\\b`));
      await expect(
        page.getByRole("heading", { name: "Organization billing", level: 1 }),
      ).toBeVisible();
      // A plan record shows the meters; a sales-provisioned plan says so instead.
      await expect(
        page
          .getByText("Usage against the plan")
          .or(page.getByText("A plan agreed with Academorix"))
          .first(),
      ).toBeVisible();
      const custom = await page.getByText("A plan agreed with Academorix").isVisible();
      if (!custom) {
        await expect(page.getByRole("group", { name: "Usage against the plan" })).toBeVisible();
        await expect(page.getByText("One more academy")).toBeVisible();
        await expect(
          page
            .getByText("Organization invoice")
            .or(page.getByText("No invoices for the next period"))
            .first(),
        ).toBeVisible();
      }
      await expect(
        page.getByText("Billing is for the organization's owners and admins"),
      ).toHaveCount(0);
    });

    test("map: every academy is listed with its name; choosing one opens its places", async ({
      page,
    }) => {
      await openConsole(page, "/settings/organization/map");
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${mode}\\b`));
      await expect(page.getByRole("heading", { name: "Organization map", level: 1 })).toBeVisible();
      const elite = page.getByRole("button", { name: /Elite Sports Academy/ });
      const ace = page.getByRole("button", { name: /Ace Tennis Club/ });
      await expect(elite).toBeVisible();
      await expect(ace).toBeVisible();
      await elite.click();
      await expect(elite).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByRole("heading", { name: "Elite Sports Academy", level: 2 }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(elite).toHaveAttribute("aria-pressed", "false");
    });
  });
}

test.describe("organization pages (front desk, not a member)", () => {
  test.use({ storageState: storageStatePath("frontDesk"), viewport: { width: 1440, height: 900 } });

  // The settings window may not offer these pages to the front desk at all; either way the
  // organization's figures and academies never show (the server refuses, the page says why).
  test("billing shows none of the organization's figures", async ({ page }) => {
    await openConsole(page, "/settings/organization/billing");
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Usage against the plan")).toHaveCount(0);
    await expect(page.getByText("Organization invoice")).toHaveCount(0);
  });

  test("the map lists none of the organization's academies", async ({ page }) => {
    await openConsole(page, "/settings/organization/map");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: /Ace Tennis Club/ })).toHaveCount(0);
  });
});
