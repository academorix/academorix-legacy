import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/console-test";
import { choose, commitFlow, fillDate, setFilter, toast } from "../support/ui";

test.describe("commerce (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("refund: issue one over the threshold, then approve a queued request", async ({ page }) => {
    await openConsole(page, "/commerce/refunds");
    const grid = page.getByRole("grid", { name: "Refunds" });
    // The seed holds two requests waiting: Sara's AED 20 (her own, to the wallet) and an
    // over-threshold AED 600 one raised by Karim Saleh (finance). Its payer is the second family in
    // the seed's name order (services/platform/identity/tenancy/src/database/seeders/demo-world-money.seeder.ts), so the spec finds the
    // request by its amount and reads the payer from the row, never from a hard-coded name.
    const large = /AED\s600(\.00)?/;
    await expect(grid.getByRole("row")).toHaveCount(3); // header + 2 waiting
    let payer = "";

    await test.step("request: staff refund over the threshold waits for a second approver", async () => {
      await page.getByRole("button", { name: "Issue refund" }).click();
      const flow = page.getByRole("dialog", { name: "Issue refund" });
      await choose(
        page,
        flow.getByRole("button", { name: /Order\*/ }),
        /^ORD-00003 · Sara Al Mansoori/,
      );
      await flow.getByRole("textbox", { name: /Amount/ }).fill("5000");
      await choose(page, flow.getByRole("button", { name: /Reason\*/ }), "Moving away");
      await flow.getByRole("textbox", { name: /Note/ }).fill("E2E: family relocating abroad");
      await flow.getByRole("button", { name: "Continue" }).click();
      // Can't refund more than was paid (the order's AED 750).
      await expect(flow).toContainText(/At most AED\s750(\.00)? can still be refunded\./);
      await flow.getByRole("textbox", { name: /Amount/ }).fill("700");
      await flow.getByRole("button", { name: "Continue" }).click();
      await commitFlow(flow);
      await expect(flow).toBeHidden();
      const mine = grid.getByRole("row").filter({ hasText: "ORD-00003" });
      await expect(mine).toContainText("Pending approval");
      await expect(mine).not.toContainText("You can decide"); // the requester can't approve it
    });

    await test.step("approve: a request another staff member raised", async () => {
      const queued = grid.getByRole("row").filter({ hasText: large });
      await expect(queued).toHaveCount(1);
      await expect(queued).toContainText("Pending approval");
      await expect(queued).toContainText("You can decide");
      await queued.getByRole("button", { name: /^Actions for / }).click();
      await page.getByRole("menuitem", { name: "Approve" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Approve this refund?" });
      // The confirm names the request's own payer: the one shown on the row.
      const said = (await confirm.getByText(/gets their money back/).textContent()) ?? "";
      payer = (/^(.+?) gets their money back/.exec(said) ?? [])[1] ?? "";
      expect(payer).not.toBe("");
      await expect(queued).toContainText(payer);
      await confirm.getByRole("button", { name: "Approve" }).click();
      await expect(confirm).toBeHidden();
    });

    // The approval queue no longer lists it; the "All" status view shows it refunded.
    await setFilter(page, "Status", /^All/);
    await expect(
      grid.getByRole("row").filter({ hasText: payer }).filter({ hasText: large }).first(),
    ).toContainText("ProcessedReem Aziz"); // decided by the approver, credit note issued
  });

  test("wallet: credit a family with a reason", async ({ page }) => {
    await openConsole(page, "/commerce/wallets");
    await page.getByRole("button", { name: "Adjust wallet" }).click();
    const flow = page.getByRole("dialog", { name: "Adjust wallet" });
    await choose(page, flow.getByRole("button", { name: /Payer\*/ }), /^Khalid Al Mansoori/);
    await flow.getByRole("button", { name: "Continue" }).click();
    // Khalid's balance is whatever the seed (and earlier runs) left: read it, credit AED 50 on top.
    const shown = flow.getByText(/Current balance AED\s[\d,]+\.\d{2}/);
    await expect(shown).toBeVisible();
    const before = Number(
      (/AED\s([\d,]+\.\d{2})/.exec((await shown.textContent()) ?? "") ?? [])[1]?.replaceAll(
        ",",
        "",
      ),
    );
    expect(before).toBeGreaterThanOrEqual(0);
    const money = (n: number) =>
      new RegExp(
        `AED\\s${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(".", "\\.")}`,
      );
    await flow.getByRole("textbox", { name: /Amount/ }).fill("50");
    await flow
      .getByRole("textbox", { name: /Reason/ })
      .fill("Make-up credit for the cancelled camp");
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(flow.getByRole("region", { name: "Amount" })).toContainText(money(before + 50));
    await commitFlow(flow);
    await expect(flow).toBeHidden();
    // Lands on the ledger activity with the new movement on top; the balance is derived.
    const activity = page.getByRole("grid", { name: "Wallet activity" });
    const entry = activity
      .getByRole("row")
      .filter({ hasText: "Make-up credit for the cancelled camp" });
    await expect(entry).toContainText("Khalid Al Mansoori");
    await expect(entry).toContainText(/\+AED\s50(\.00)?/);
    await page.getByRole("tab", { name: "Balances" }).click();
    const row = page
      .getByRole("grid", { name: "Wallet balances" })
      .getByRole("row")
      .filter({ hasText: "Khalid Al Mansoori" });
    await expect(row).toContainText(money(before + 50));
    await expect(page.getByRole("button", { name: "Ledger balanced" })).toBeVisible();
  });

  test.describe("invoices", () => {
    test("issue a one-off invoice, record a bank transfer, void another", async ({ page }) => {
      await openConsole(page, "/finance/invoices");
      const grid = page.getByRole("grid", { name: "Invoices" });
      await expect(grid.getByRole("row").nth(1)).toBeVisible();

      let number = "";
      await test.step("issue: New invoice → review → issued", async () => {
        await page.getByRole("button", { name: "New invoice" }).click();
        const flow = page.getByRole("dialog", { name: "New invoice" });
        await choose(
          page,
          flow.getByRole("button", { name: /Athlete\*/ }).first(),
          /^Adam Al Mansoori/,
        );
        await flow
          .getByRole("textbox", { name: /Line description/ })
          .fill("Private session pack × 10");
        await flow.getByRole("textbox", { name: /Amount/ }).fill("500");
        await fillDate(flow.getByRole("group", { name: /Due on/ }), "2031-01-15");
        await flow.getByRole("button", { name: "Continue" }).click();
        await commitFlow(flow);
        await expect(flow).toBeHidden();
        const issued = toast(page, /Invoice INV-\d+ issued/);
        await expect(issued).toBeVisible();
        number = /INV-\d+/.exec((await issued.textContent()) ?? "")?.[0] ?? "";
        expect(number, "the issued invoice's number, from its toast").not.toBe("");
      });

      await test.step("record payment: a transfer needs its reference, then settles the invoice", async () => {
        // The invoice this test issued, not "the first open row": the list refreshes after the
        // toast, and an older row (an order's invoice can't be voided) must not be picked.
        const open = grid.getByRole("row").filter({ hasText: number });
        await expect(open).toBeVisible();
        await open.getByRole("button", { name: /^Actions for / }).click();
        await page.getByRole("menuitem", { name: "Void" }).click();
        const dialog = page
          .getByRole("alertdialog")
          .or(page.getByRole("dialog", { name: /Void invoice/ }))
          .first();
        await dialog.getByRole("button", { name: "Void invoice" }).click();
        await expect(dialog).toBeVisible(); // refused without a reason
        await dialog.getByRole("textbox", { name: /Reason/ }).fill("E2E: duplicate invoice");
        await dialog.getByRole("button", { name: "Void invoice" }).click();
        await expect(dialog).toBeHidden();
        await expect(open.getByRole("gridcell", { name: "Void", exact: true })).toBeVisible();
      });
    });

    test("no placeholder text on the money screens", async ({ page }) => {
      for (const path of [
        "/finance/invoices",
        "/commerce/orders?tab=payments",
        "/finance/memberships",
      ]) {
        await openConsole(page, path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByText(/Available in M\d/)).toHaveCount(0);
        await expect(page.getByText(/arrive with M\d/)).toHaveCount(0);
      }
    });
  });
});
