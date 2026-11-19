import { apiAs, asNumber, dig, expectOk } from "../support/live/api";
import { ELITE, staff } from "../support/live/personas";
import { expect, test } from "../support/live/test";
import { openConsole } from "../support/live/ui";

/*
 * J4 — reports and analytics render real figures (owner, Elite). "Real" means: the numbers on
 * screen come from the backend's read models, so the headline athlete count matches the people
 * service, and no tile shows a placeholder, NaN or a skeleton that never resolves.
 */

test.use({ persona: "owner" });

const BROKEN = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/;

test("the academy dashboard's KPI strip carries real figures", async ({ page }) => {
  await openConsole(page, "/");
  const kpis = page.getByRole("group", { name: "Academy KPIs" });
  await expect(kpis).toBeVisible();
  for (const label of [/Active athletes/, /Collected this month/, /Overdue/]) {
    const tile = kpis.getByRole("link", { name: label });
    await expect(tile).toBeVisible();
    // The tile is an overlay link with no text of its own: its accessible name carries the figure
    // ("Active athletes: 42 — open the details").
    await expect(tile, "a figure, not a dash or skeleton").toHaveAccessibleName(/\d/);
  }
  await expect(page.getByText(BROKEN)).toHaveCount(0);

  const owner = await apiAs(staff.owner.email, ELITE);
  try {
    const athletes = expectOk(
      await owner.api.get("/people/athletes", { limit: 1 }),
      "athlete total",
    );
    const total = asNumber(dig(athletes, "total")) ?? 0;
    expect(total, "the seed has athletes").toBeGreaterThan(0);
    const active =
      (await kpis.getByRole("link", { name: /Active athletes/ }).getAttribute("aria-label")) ?? "";
    const shown = Number((/\d[\d,]*/.exec(active) ?? ["0"])[0].replace(/,/g, ""));
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(total);
  } finally {
    await owner.dispose();
  }
});

for (const [path, heading] of [
  ["/reports", "Reports & exports"],
  ["/attendance/analytics", "Attendance analytics"],
  ["/finance/overview", "Finance overview"],
] as const) {
  test(`${path} renders without placeholders`, async ({ page }) => {
    await openConsole(page, path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page.getByText(BROKEN)).toHaveCount(0);
    await expect(page.getByText(/Available in M\d|arrive with M\d|Coming soon/)).toHaveCount(0);
    await expect(page.getByRole("progressbar")).toHaveCount(0); // loading finished
  });
}
