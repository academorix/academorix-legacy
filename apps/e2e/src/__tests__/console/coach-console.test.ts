import { expect, openConsole, test } from "../support/console-test";

/*
 * The coach console (Daniel): his teams' areas only. Gated routes show the calm "no
 * access" note — never a blank page — and the nav lists only what he may open.
 */

test.use({ persona: "consoleCoach" });

const ALLOWED: readonly [string, RegExp][] = [
  ["/", /Hello, Daniel/],
  ["/schedule/calendar", /Schedule/],
  ["/teams", /Teams/],
  ["/people/athletes", /Athletes/],
  ["/development/performance", /Performance/],
  ["/studio", /Studio|Boards/],
  ["/communication/messages", /Messages/],
  ["/me", /My profile/],
];

const GATED = [
  "/finance/invoices",
  "/finance/payroll",
  "/commerce/orders",
  "/settings/billing",
  "/settings/general",
  "/health/medical",
  "/enrollment/leads",
  "/front-desk",
  "/academy/organizations",
  "/reports",
];

test.describe("coach console (Daniel)", () => {
  test("the dashboard is the coach's own", async ({ page }) => {
    await openConsole(page, "/");
    await expect(page.getByRole("heading", { name: "Hello, Daniel", level: 1 })).toBeVisible();
    for (const panel of ["My sessions today", "Attendance to take", "Assessments due"])
      await expect(page.getByRole("heading", { name: panel })).toBeVisible();
    // The analytics strip and the per-team attendance chart (ANALYTICS.md, coach placement).
    await expect(page.getByRole("group", { name: "Your teams at a glance" })).toBeVisible();
    await expect(page.getByText("Attendance by team · 30 days")).toBeVisible();
    // No academy-wide money on a coach's dashboard.
    await expect(page.getByText(/Collected|Revenue|Arrears/)).toHaveCount(0);
  });

  test("the nav lists only the coach's areas", async ({ page }) => {
    await openConsole(page, "/");
    const nav = page.getByRole("complementary", { name: "Console navigation" });
    for (const hidden of ["Finance", "Commerce", "Front desk", "Enrollment", "Settings"])
      await expect(nav.getByText(hidden, { exact: true })).toHaveCount(0);
    for (const shown of ["Schedule", "Teams", "Coach Studio"])
      await expect(nav.getByText(shown, { exact: true }).first()).toBeVisible();
  });

  for (const [path, heading] of ALLOWED)
    test(`opens ${path}`, async ({ page }) => {
      await openConsole(page, path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(heading);
      await expect(page.getByTestId("no-access")).toHaveCount(0);
    });

  for (const path of GATED)
    test(`${path} shows the no-access note`, async ({ page }) => {
      await openConsole(page, path);
      const note = page.getByTestId("no-access");
      await expect(note).toBeVisible();
      await expect(note).toContainText("Your role can't see");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });

  test("a register opens a child's medical card, which the server opens or keeps locked", async ({
    page,
  }) => {
    await openConsole(page, "/attendance/registers?range=month");
    const grid = page.getByRole("grid", { name: "Registers" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await grid.getByRole("row").nth(1).getByRole("rowheader").click();
    const register = page.getByRole("dialog", { name: "Attendance register" });
    await expect(register).toBeVisible();
    await register
      .getByRole("button", { name: /^Open .*'s medical card$/ })
      .first()
      .click();
    const card = page.getByRole("dialog", { name: "Medical card" });
    await expect(card).toBeVisible();
    // Never a blank sheet or an error: the card (allergies first), the "not filled in yet" warning
    // for a child with no card, or the locked answer with the next window. The server decides.
    const allergies = card.getByRole("heading", { name: "Allergies" });
    const notFilled = card.getByText("No medical card yet", { exact: true });
    await expect(allergies.or(notFilled).or(card.getByText("Locked", { exact: true }))).toBeVisible(
      { timeout: 15_000 },
    );
    // Open (filled or not): the view is logged.
    if ((await allergies.isVisible()) || (await notFilled.isVisible()))
      await expect(card.getByText("This view is logged")).toBeVisible();
    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toBeHidden();
  });

  test("safeguarding: no cases, but a concern can be raised", async ({ page }) => {
    await openConsole(page, "/health/safeguarding");
    // ACA-3192: the page opens to a coach (they may raise a concern) as the restricted state.
    await expect(page.getByTestId("safeguarding-restricted")).toContainText(
      "Designated Safeguarding Lead",
    );
    await page.getByRole("button", { name: "Raise a concern" }).click();
    await expect(page.getByRole("dialog", { name: "Raise a concern" })).toBeVisible();
  });

  test("an old /ai link opens the assistant, not a no-access page", async ({ page }) => {
    await page.goto("/ai/coach");
    await expect(page.getByRole("dialog", { name: "Academorix Assistant" })).toBeVisible();
    await expect(page.getByTestId("no-access")).toHaveCount(0);
  });

  test("athletes are his teams' only", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
    // Zain swims in Lina's squad — not one of Daniel's teams.
    await expect(page.getByText("Zain Rahman")).toHaveCount(0);
  });
});
