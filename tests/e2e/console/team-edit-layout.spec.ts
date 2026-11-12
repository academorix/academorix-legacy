import { API_URL } from "../api/support/env";
import { expect, openConsole, test } from "../support/console-test";

/*
 * T17 — the Edit team drawer lays its fields out in even pairs (team-create-flow.tsx): Team name
 * takes the full row, then sport · age group, level · capacity, season · head coach. No field is
 * left alone on a row, which is what the owner saw (a lone Head coach).
 */

const PAIRS = [
  ["sportKey", "ageGroup"],
  ["level", "capacity"],
  ["seasonId", "headCoachStaffId"],
] as const;

test("the Edit team drawer pairs its fields, Team name on its own full row", async ({ page }) => {
  const r = await page.request.get(`${API_URL}/tenancy/teams`);
  expect(r.ok(), `GET /tenancy/teams: ${r.status()}`).toBe(true);
  const { teams } = (await r.json()) as { teams: { team: { id: string; name: string } }[] };
  const team = teams[0]?.team;
  expect(team, "the seed has a team").toBeTruthy();

  await openConsole(page, `/teams/${team!.id}/edit`);
  const drawer = page.getByRole("dialog", { name: "Edit team" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("textbox", { name: /Team name/ })).toHaveValue(team!.name);

  const box = async (name: string) => {
    const field = drawer.locator(`[data-field="${name}"]`);
    await expect(field).toBeVisible();
    const b = await field.boundingBox();
    expect(b, `${name} has a box`).not.toBeNull();
    return b!;
  };

  // An edit never moves a team between branches, so Branch is not offered.
  await expect(drawer.locator('[data-field="branchScopeId"]')).toHaveCount(0);

  const name = await box("name");
  let above = name.y + name.height;
  for (const [left, right] of PAIRS) {
    const a = await box(left);
    const b = await box(right);
    // Same row, side by side, each about half of the name row's width.
    expect(Math.abs(a.y - b.y), `${left} and ${right} share a row`).toBeLessThan(2);
    expect(a.x + a.width, `${left} sits before ${right}`).toBeLessThanOrEqual(b.x + 1);
    for (const half of [a, b]) expect(half.width).toBeLessThan(name.width * 0.6);
    // Rows run top to bottom in the order above.
    expect(a.y, `${left} is below the row before it`).toBeGreaterThanOrEqual(above - 1);
    above = a.y + a.height;
  }
  // Team name spans both columns.
  const sport = await box("sportKey");
  const age = await box("ageGroup");
  expect(name.width).toBeGreaterThan(age.x + age.width - sport.x - 2);
});
