import { expect, openConsole, test } from "../support/console-test";
import { setFilter } from "../support/ui";

test.describe("families (owner)", () => {
  test("one households read: list, search, open a household", async ({ page }) => {
    const householdCalls: string[] = [];
    const athleteCalls: string[] = [];
    page.on("request", (r) => {
      const url = r.url();
      if (/\/people\/households\b/.test(url)) householdCalls.push(url);
      if (/\/admin\/athletes\/[^/?]+/.test(url)) athleteCalls.push(url);
    });

    await openConsole(page, "/people/guardians");
    await expect(
      page.getByRole("heading", { name: "Families & guardians", level: 1 }),
    ).toBeVisible();
    const grid = page.getByRole("grid", { name: "Households" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    // The list needs no per-athlete reads (fixture mode makes no HTTP calls at all).
    expect(athleteCalls).toEqual([]);
    expect(householdCalls.length).toBeLessThanOrEqual(1);

    await page.getByPlaceholder("Guardian, child, email or phone").fill("Al Mansoori");
    await expect(grid.getByRole("rowheader", { name: /Al Mansoori household/ })).toBeVisible();
    await expect(grid.getByRole("row")).toHaveCount(2);

    // Server-side filter: Balance → "Owes money" keeps only households with a balance due
    // (the seed's balances change with its generator, so check every row, not one family).
    await page.getByPlaceholder("Guardian, child, email or phone").fill("");
    await setFilter(page, "Balance", "Owes money");
    await expect(page.getByRole("grid", { name: "Active filters" })).toContainText(
      /Balance:\s*Owes money/,
    );
    const owing = grid.getByRole("row").filter({ has: page.getByRole("rowheader") });
    await expect(owing.first()).toBeVisible();
    for (const row of await owing.all()) await expect(row).toContainText(/AED\s[1-9]/);
    await page.getByPlaceholder("Guardian, child, email or phone").fill("Al Mansoori");

    await grid.getByRole("rowheader", { name: /Al Mansoori household/ }).click();
    await expect(page).toHaveURL(/\/people\/guardians\/[^/]+$/);
    const drawer = page.getByRole("dialog").last();
    await expect(drawer.getByText("Guardians · contact order")).toBeVisible();
    // Her name opens her (the marketing-consent list names her too).
    await expect(drawer.getByRole("button", { name: "Open Sara Al Mansoori" })).toBeVisible();
    await expect(drawer.getByText("Children", { exact: true })).toBeVisible();
    await expect(drawer.getByRole("link", { name: /Al Mansoori$/ }).first()).toBeVisible();

    await drawer.getByRole("link", { name: "Link a guardian" }).click();
    await expect(page).toHaveURL(/\/people\/guardians\/link\?household=/);
    await expect(page.getByRole("dialog", { name: "Link a guardian" })).toBeVisible();
  });
});
