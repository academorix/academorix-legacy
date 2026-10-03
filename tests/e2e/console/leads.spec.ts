import { mkdirSync } from "node:fs";

import { expect, openConsole, test } from "../support/console-test";
import { setChecked } from "../support/ui";

/*
 * /enrollment/leads — Board | List. The board is the Pro Kanban pipeline; the list is the
 * same leads (same search and filters) as a DataGrid, synced to ?view=list, with sorting,
 * selection, bulk actions and CSV. A row opens the lead drawer.
 */

const SHOTS = ".cache/screens";

test.describe("Leads: board and list", () => {
  test("the switch shows a sortable list synced to ?view=list", async ({ page }) => {
    await openConsole(page, "/enrollment/leads");
    const views = page.getByRole("radiogroup", { name: "Leads view" });
    await expect(views).toBeVisible();
    await expect(page.getByLabel("Lead pipeline")).toBeVisible();

    await views.getByRole("radio", { name: "List" }).click();
    await expect(page).toHaveURL(/[?&]view=list/);
    const grid = page.getByRole("grid", { name: /^Leads/ });
    await expect(grid).toBeVisible();
    for (const h of [
      "Name",
      "Child / age group",
      "Source",
      "Stage",
      "Owner",
      "Last contact",
      "Created",
    ])
      await expect(grid.getByRole("columnheader", { name: h })).toBeVisible();

    // Sorting by name.
    await grid.getByRole("columnheader", { name: "Name" }).click();
    await expect(grid.getByRole("columnheader", { name: "Name" })).toHaveAttribute(
      "aria-sort",
      /ascending|descending/,
    );

    // The page's search filters the list too.
    const rows = grid.getByRole("row");
    const before = await rows.count();
    await page.getByRole("searchbox", { name: "Search leads" }).fill("zzzz-no-such-lead");
    await expect(page.getByText("No leads match")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search leads" }).fill("");
    await expect(rows).toHaveCount(before);

    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/leads-list-1440.png` });

    // A row opens the lead drawer.
    await grid.getByRole("row").nth(1).getByRole("rowheader").click();
    await expect(page.getByRole("dialog").last()).toBeVisible();
    await expect(page).toHaveURL(/\/enrollment\/leads\/led_/);
  });

  test("a deep link opens the list and selection offers bulk actions", async ({ page }) => {
    await openConsole(page, "/enrollment/leads?view=list");
    const grid = page.getByRole("grid", { name: /^Leads/ });
    await expect(grid).toBeVisible();
    await setChecked(grid.getByRole("row").nth(1).getByRole("checkbox"));
    await expect(page.getByRole("button", { name: /Mark contacted/ })).toBeVisible();
    const assign = page.getByRole("button", { name: /Assign to me/ });
    await expect(assign).toBeVisible();
    await assign.click();
    await expect(page.getByText(/assigned to you|already yours/)).toBeVisible();
  });
});

test.describe("Leads list at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  test("rows become cards", async ({ page }) => {
    await page.goto("/enrollment/leads?view=list");
    await expect(page.getByRole("list", { name: "Leads" })).toBeVisible();
    await expect(page.getByRole("grid", { name: /^Leads/ })).toHaveCount(0);
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/leads-list-375.png` });
  });
});
