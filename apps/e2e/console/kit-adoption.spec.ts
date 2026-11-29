import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";

/*
 * Row 12.35 (console kit adoption): KPI groups on the log pages and Activity on campaigns.
 * The phone-only pieces (language in the nav sheet header, the account sheet's brand banner)
 * are in mobile-smoke.spec.ts.
 */

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

test("delivery log: a KPI group per status; a tile filters the table to its status", async ({
  page,
}) => {
  await openConsole(page, "/communication/notifications/log");
  await expect(page.getByRole("heading", { name: "Delivery log", level: 1 })).toBeVisible();
  const kpis = page.getByRole("group", { name: "Deliveries by status" });
  await expect(kpis).toBeVisible();
  // Each tile is a filter button (its header is aria-hidden), named "Failed: 3 — show only these".
  for (const status of ["Queued", "Sent", "Delivered", "Failed", "Bounced"])
    await expect(kpis.getByRole("button", { name: new RegExp(`^${status}:`) })).toBeVisible();

  const failed = kpis.getByRole("button", { name: /^Failed:.*show only these/ });
  await expect(failed).toHaveAttribute("aria-pressed", "false");
  await failed.click();
  await expect(failed).toHaveAttribute("aria-pressed", "true");
  // Pressing again clears the filter.
  await failed.click();
  await expect(failed).toHaveAttribute("aria-pressed", "false");
});

test("access log: a KPI group over the entries the table shows", async ({ page }) => {
  await openConsole(page, "/health/access-log");
  await expect(page.getByRole("heading", { name: "Access log", level: 1 })).toBeVisible();
  const kpis = page.getByRole("group", { name: "Access log figures" });
  await expect(kpis).toBeVisible();
  for (const label of ["Entries", "Staff", "Athletes", "Exports"])
    await expect(kpis.getByRole("term").filter({ hasText: label })).toBeVisible();
});

test("campaign detail: an Activity panel with the campaign's history", async ({ page }) => {
  await openConsole(page, "/marketing/campaigns");
  const first = page.getByRole("grid").first().getByRole("rowheader").first();
  test.skip(!(await first.isVisible().catch(() => false)), "the seed has no campaign");
  await first.click();
  await expect(page).toHaveURL(/\/marketing\/campaigns\/[^/]+$/);
  await expect(page.getByRole("heading", { name: "Activity", level: 2 })).toBeVisible();
  // The owner reads the history: a count of recorded events, or the empty note (not "denied").
  await expect(page.getByText(/\d+ recorded events?|No changes recorded yet/)).toBeVisible();
});
