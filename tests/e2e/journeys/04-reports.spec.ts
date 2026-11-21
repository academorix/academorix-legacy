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

/**
 * A KPI tile's figure. The tile's link is an overlay with no text of its own (MetricKpi: a stretched
 * \`<Link aria-label>\`; the visible value sits under it, outside the link), so the figure is read from the
 * link's accessible name, "{label}: {value}, {change}, {comparison} — open the details": the part after the
 * label up to the first comma. A dash or a skeleton has no digit there (the comparison's "30" does not count).
 */
export const figureOf = (name: string, label: string): string => {
  const at = name.indexOf(`${label}:`);
  if (at < 0) return "";
  return (name.slice(at + label.length + 1).split(/, | — open/)[0] ?? "").trim();
};

test("the academy dashboard's KPI strip carries real figures", async ({ page }) => {
  await openConsole(page, "/");
  const kpis = page.getByRole("group", { name: "Academy KPIs" });
  await expect(kpis).toBeVisible();
  for (const label of ["Active athletes", "Collected this month", "Overdue"]) {
    const tile = kpis.getByRole("link", { name: new RegExp(label) });
    await expect(tile).toBeVisible();
    // The link is an overlay without text: its accessible name carries the figure (see figureOf).
    const name = (await tile.getAttribute("aria-label")) ?? "";
    expect(figureOf(name, label), `${label}: a figure, not a dash or skeleton`).toMatch(/\d/);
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
    const active = figureOf(
      (await kpis.getByRole("link", { name: /Active athletes/ }).getAttribute("aria-label")) ?? "",
      "Active athletes",
    );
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
