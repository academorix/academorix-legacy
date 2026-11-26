import { expect, openConsole, test } from "../support/console-test";

/*
 * ACA-2374: from 640 to 767 px the rail is hidden and there is no phone bottom bar, so the top
 * bar's menu toggle must open the navigation (the rail in a sheet), and a page in it must open.
 */

test.describe("navigation at a tablet width (owner)", () => {
  test.use({ viewport: { width: 700, height: 900 } });

  test("700 px: the menu toggle opens the navigation and a page in it opens", async ({ page }) => {
    await openConsole(page, "/");
    const toggle = page.getByTestId("top-bar").getByRole("button", { name: "Open navigation" });
    await expect(toggle).toBeVisible();
    await toggle.click();
    const sheet = page.getByTestId("rail-sheet");
    await expect(sheet).toBeVisible();
    const link = sheet.getByRole("link").filter({ hasText: /\S/ }).first();
    await expect(link).toBeVisible();
    const href = (await link.getAttribute("href")) ?? "";
    expect(href).toMatch(/^\//);
    await link.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(href.split(/[?#]/)[0]);
    // Choosing a page closes the sheet.
    await expect(sheet).toBeHidden();
  });
});
