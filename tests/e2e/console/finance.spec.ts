import { pinClock } from "../support/clock";
import { expect, openConsole, test } from "../support/fixtures";
import { choose, commitFlow } from "../support/ui";

test.describe("commerce (owner)", () => {
  test.beforeEach(async ({ page }) => {
    await pinClock(page);
  });

  test("refund: issue one over the threshold, then approve a queued request", async ({ page }) => {
    await openConsole(page, "/refunds");
    const grid = page.getByRole("grid", { name: "Refunds" });
    await expect(grid.getByRole("row")).toHaveCount(3); // header + 2 waiting

    await test.step("request: staff refund over the threshold waits for a second approver", async () => {
      await page.getByRole("button", { name: "Issue refund" }).click();
      const flow = page.getByRole("dialog", { name: "Issue refund" });
      await choose(page, flow.getByRole("button", { name: /Order\*/ }), /^ORD-2011 · Tarek Hayek/);
      await flow.getByRole("textbox", { name: /Amount/ }).fill("2000");
      await choose(page, flow.getByRole("button", { name: /Reason\*/ }), "Moving away");
      await flow.getByRole("textbox", { name: /Note/ }).fill("E2E: family relocating abroad");
      await flow.getByRole("button", { name: "Continue" }).click();
      await expect(flow).toContainText("At most AED 1,260 can still be refunded."); // can't refund more than was paid
      await flow.getByRole("textbox", { name: /Amount/ }).fill("900");
      await flow.getByRole("button", { name: "Continue" }).click();
      await commitFlow(flow);
      await expect(flow).toBeHidden();
      const mine = grid.getByRole("row").filter({ hasText: "Tarek Hayek" });
      await expect(mine).toContainText("Pending approval");
      await expect(mine).not.toContainText("You can decide"); // the requester can't approve it
    });

    await test.step("approve: a request another staff member raised", async () => {
      const queued = grid.getByRole("row").filter({ hasText: "Jad Aziz" });
      await expect(queued).toContainText("You can decide");
      await queued.getByRole("button", { name: /^Actions for / }).click();
      await page.getByRole("menuitem", { name: "Approve" }).click();
      const confirm = page.getByRole("alertdialog", { name: "Approve this refund?" });
      await expect(confirm).toContainText("Jad Aziz gets their money back to their card.");
      await confirm.getByRole("button", { name: "Approve" }).click();
      await expect(confirm).toBeHidden();
    });

    // The approval queue no longer lists it; the "All" status view shows it refunded.
    await choose(page, page.getByRole("button", { name: /Status$/ }), /^All/);
    await expect(grid.getByRole("row").filter({ hasText: "Jad Aziz" }).first()).toContainText(
      "ProcessedReem Aziz",
    ); // decided by the approver, credit note issued
  });

  test("wallet: credit a family with a reason", async ({ page }) => {
    await openConsole(page, "/wallets");
    await page.getByRole("button", { name: "Adjust wallet" }).click();
    const flow = page.getByRole("dialog", { name: "Adjust wallet" });
    await choose(page, flow.getByRole("button", { name: /Payer\*/ }), /^Khalid Al Mansoori/);
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(flow.getByText("Current balance AED 30")).toBeVisible();
    await flow.getByRole("textbox", { name: /Amount/ }).fill("50");
    await flow
      .getByRole("textbox", { name: /Reason/ })
      .fill("Make-up credit for the cancelled camp");
    await flow.getByRole("button", { name: "Continue" }).click();
    await expect(flow.getByRole("region", { name: "Amount" })).toContainText("AED 80");
    await commitFlow(flow);
    await expect(flow).toBeHidden();
    // Lands on the ledger activity with the new movement on top; the balance is derived.
    const activity = page.getByRole("grid", { name: "Wallet activity" });
    const entry = activity
      .getByRole("row")
      .filter({ hasText: "Make-up credit for the cancelled camp" });
    await expect(entry).toContainText("Khalid Al Mansoori");
    await expect(entry).toContainText("+AED 50");
    await page.getByRole("tab", { name: "Balances" }).click();
    const row = page
      .getByRole("grid", { name: "Wallet balances" })
      .getByRole("row")
      .filter({ hasText: "Khalid Al Mansoori" });
    await expect(row).toContainText("AED 80");
    await expect(page.getByRole("button", { name: "Ledger balanced" })).toBeVisible();
  });
});
