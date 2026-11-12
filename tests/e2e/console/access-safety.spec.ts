import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { choose, commitFlow, toast } from "../support/ui";

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

test.describe("safeguarding — the DSL rota only", () => {
  test("owner (DSL) sees the case queue and opens a case", async ({ page }) => {
    await openConsole(page, "/health/safeguarding");
    await expect(page.getByRole("heading", { name: "Safeguarding", level: 1 })).toBeVisible();
    await expect(page.getByText(/Designated Safeguarding Lead rota:/)).toBeVisible();
    // On the rota line itself; the account button in the shell also names Reem.
    await expect(page.getByText(/Designated Safeguarding Lead rota:/)).toContainText("Reem Aziz");
    await expect(page.getByRole("radio", { name: /^Queue/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const grid = page.getByRole("grid", { name: /Open cases/ });
    const firstCase = grid.getByRole("rowheader").first();
    await expect(firstCase).toContainText(/SG-\d{4}-\d{3}/);
    await firstCase.click();
    await expect(page).toHaveURL(/\/health\/safeguarding\/[^/]+$/);
    await expect(page.getByRole("dialog").last()).toContainText(/SG-\d{4}-\d{3}/);
  });

  test.describe("as front desk", () => {
    test.use({ persona: "frontDesk" });

    test("front desk gets the restricted state and no case data", async ({ page }) => {
      await openConsole(page, "/health/safeguarding");
      const restricted = page.getByRole("status").filter({ hasText: "Restricted" });
      await expect(restricted).toContainText(
        "only the Designated Safeguarding Lead and people they add can open the case log",
      );
      await expect(restricted).toContainText("I’m concerned");
      await expect(page.getByRole("grid", { name: /Open cases/ })).toHaveCount(0);
      await expect(page.getByText(/SG-\d{4}-\d{3}/)).toHaveCount(0);
    });

    test("front desk checks an athlete in at reception", async ({ page }) => {
      await openConsole(page, "/front-desk");
      await expect(page.getByRole("heading", { name: "Reception", level: 1 })).toBeVisible();
      // The seeded session's title is "U10 Boys — passing and movement", so match the prefix. The
      // row is held by the child's name, so it stays this row once checked in (a locator that
      // filtered on the "Check in" button would move on to the next waiting child).
      const arrivals = page.getByRole("list", { name: /^Arrivals for U10 Boys/ });
      const adam = arrivals.getByRole("listitem").filter({ hasText: "Adam Al Mansoori" });
      // No "Medical alert" here: the flag comes from the safety medical card, which the seed doesn't create.
      await expect(adam).toContainText("Expected");
      // The strip is a KpiStrip (role group); its second figure is "On site".
      const onSite = page
        .getByRole("group", { name: "Today at a glance" })
        .getByRole("definition")
        .nth(1);
      const before = Number(await onSite.textContent());
      await adam.getByRole("button", { name: "Check in" }).click();
      await expect(adam).toContainText("Checked in");
      await expect(adam.getByRole("button", { name: "Pickup" })).toBeVisible();
      await expect(onSite).toHaveText(String(before + 1));
    });
  });
});

test.describe("users & access (owner)", () => {
  test("explain access answers yes/no with the grant that decides it", async ({ page }) => {
    await openConsole(page, "/settings/users");
    const hessa = page.getByRole("listitem").filter({ hasText: "Hessa Al Suwaidi" });
    await hessa.getByRole("button", { name: "Explain access" }).click();
    const explain = page.getByRole("dialog", { name: "Explain access" });
    await expect(
      explain.getByRole("heading", { name: "Explain Hessa Al Suwaidi's access" }),
    ).toBeVisible();
    await expect(explain.getByText("Allowed: Front desk on Elite Sports Academy.")).toBeVisible();
    await expect(
      explain
        .getByRole("listitem")
        .filter({ hasText: "Check athletes in at the desk or gate and verify pickups" }),
    ).toBeVisible();
    // A front-desk grant does not reach safeguarding cases.
    await expect(
      explain.getByRole("listitem").filter({ hasText: /^Read safeguarding cases/ }),
    ).toHaveCount(0);
  });

  test("grant a role and see it on the person", async ({ page }) => {
    await openConsole(page, "/settings/users");
    const hessa = page.getByRole("listitem").filter({ hasText: "Hessa Al Suwaidi" });
    await hessa.getByRole("button", { name: "Add grant" }).click();
    const dialog = page.getByRole("dialog", { name: "Grant access" });
    await expect(
      dialog.getByRole("heading", { name: "Give Hessa Al Suwaidi access" }),
    ).toBeVisible();
    await choose(page, dialog.getByRole("button", { name: /Role\*/ }), /^Finance/);
    await dialog
      .getByRole("textbox", { name: "Note" })
      .fill("Covers invoicing while Farah is on leave");
    await dialog.getByRole("button", { name: "Add grant" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      hessa.getByRole("button", { name: "Edit grant: Finance @ Elite Sports Academy" }),
    ).toBeVisible();

    // …and the explanation now lists it.
    await hessa.getByRole("button", { name: "Explain access" }).click();
    // Every grant is listed with its verdict for the chosen permission.
    await expect(
      page
        .getByRole("dialog", { name: "Explain access" })
        .getByRole("listitem")
        .filter({ hasText: /^Doesn't include it: Finance/ }),
    ).toBeVisible();
  });
});

test.describe("audit log (owner)", () => {
  test("shows the events this session produced", async ({ page, go }) => {
    await openConsole(page, "/settings/general");
    await page.getByRole("textbox", { name: "Phone" }).fill("+971 4 555 0199");
    await page
      .getByRole("region", { name: "Unsaved changes" })
      .getByRole("button", { name: "Save" })
      .click();
    await expect(toast(page, /saved/i)).toBeVisible();

    await go("/commerce/wallets/adjust");
    const flow = page.getByRole("dialog", { name: "Adjust wallet" });
    await choose(page, flow.getByRole("button", { name: /Payer\*/ }), /^Khalid Al Mansoori/);
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByRole("textbox", { name: /Amount/ }).fill("15");
    await flow.getByRole("textbox", { name: /Reason/ }).fill("Audit trail check credit");
    await flow.getByRole("button", { name: "Continue" }).click();
    await commitFlow(flow);
    await expect(flow).toBeHidden();

    // Client-side navigation keeps the in-memory log.
    await go("/settings/audit");
    const log = page.getByRole("grid", { name: /Audit log/ });
    const mine = log
      .getByRole("row")
      .filter({ hasText: "Reem Aziz" })
      .filter({ hasText: /Sep 28 · 09:\d\d/ });
    await expect(
      mine.filter({ hasText: "Settings changed" }).filter({ hasText: "+971 4 555 0199" }),
    ).toBeVisible();
    await expect(mine.filter({ hasText: /Wallet/i }).first()).toBeVisible();
  });

  test("a new access grant is audited", async ({ page, go }) => {
    test.fail(true, "BUG (2B-10): adding a grant in Users & access writes no audit event");
    await openConsole(page, "/settings/users");
    const hessa = page.getByRole("listitem").filter({ hasText: "Hessa Al Suwaidi" });
    await hessa.getByRole("button", { name: "Add grant" }).click();
    const dialog = page.getByRole("dialog", { name: "Grant access" });
    await choose(page, dialog.getByRole("button", { name: /Role\*/ }), /^Viewer/);
    await dialog.getByRole("button", { name: "Add grant" }).click();
    await expect(dialog).toBeHidden();
    await go("/settings/audit");
    const log = page.getByRole("grid", { name: /Audit log/ });
    await expect(
      log
        .getByRole("row")
        .filter({ hasText: "Reem Aziz" })
        .filter({ hasText: /grant|access|role/i })
        .first(),
    ).toBeVisible({ timeout: 5_000 });
  });
});
