import { asArray, asString, dig, expectOk, apiAs, type LiveApi } from "../support/live/api";
import { ELITE, staff } from "../support/live/personas";
import { expect, test } from "../support/live/test";
import { commitFlow, fillDate, openConsole, pick, toastWith } from "../support/live/ui";

/*
 * J2 — the owner bills a family and records the cash: issue a one-off invoice, record a cash
 * payment, and see the money land in Finance and on the dashboard. Reads go through the real
 * ledger (no fixture), so the "paid" status is verified from the API as well as on screen.
 */

test.use({ persona: "owner" });

async function invoiceByDescription(api: LiveApi, description: string) {
  const r = expectOk(await api.get("/commerce/admin/invoices"), "GET /commerce/admin/invoices");
  return asArray(dig(r, "invoices")).find((inv) =>
    asArray(dig(inv, "lines")).some((l) => asString(dig(l, "description")) === description),
  );
}

test("issue an invoice → record a cash payment → it shows in Finance and on the dashboard", async ({
  page,
}) => {
  // Five steps, four full page loads on a console dev server that compiles on first visit, a form
  // flow and ledger reads: on the CI runner that took longer than the default 90 s (train 20n2:
  // every attempt ended in "Test timeout of 90000ms exceeded" while only waiting for the Invoices
  // row, INV-00058 and INV-00060, which existed). The other long journeys set 180 to 240 s too.
  test.setTimeout(240_000);
  const owner = await apiAs(staff.owner.email, ELITE); // an independent read of the ledger
  try {
    const description = `E2E private session pack ${Date.now().toString(36)}`;
    const due = new Date(Date.now() + 30 * 86_400_000);

    await openConsole(page, "/");
    const collected = page
      .getByRole("group", { name: "Academy KPIs" })
      .getByRole("link", { name: /Collected this month/ });
    await expect(collected).toBeVisible();
    const flat = (t: string): string => t.replace(/\s+/g, " ").trim();
    // The tile is an overlay link with no text of its own: its accessible name carries the figure.
    const figureOf = async (tile: typeof collected): Promise<string> =>
      flat((await tile.getAttribute("aria-label")) ?? "");
    const collectedBefore = await figureOf(collected);

    await test.step("issue: New invoice → review → issued", async () => {
      await openConsole(page, "/finance/invoices");
      await page.getByRole("button", { name: "New invoice" }).click();
      const flow = page.getByRole("dialog", { name: "New invoice" });
      await pick(
        page,
        flow.getByRole("button", { name: /Athlete\*/ }).first(),
        /^Adam Al Mansoori/,
      );
      await flow.getByRole("textbox", { name: /Line description/ }).fill(description);
      await flow.getByRole("textbox", { name: /Amount/ }).fill("500");
      await fillDate(flow.getByRole("group", { name: /Due on/ }), due);
      await flow.getByRole("button", { name: "Continue" }).click();
      await commitFlow(flow);
      await expect(flow).toBeHidden();
      await expect(toastWith(page, /issued/)).toBeVisible();
    });

    const issued = await invoiceByDescription(owner.api, description);
    const number = asString(dig(issued, "number"));
    expect(number, "the new invoice has a number").toBeTruthy();
    expect(asString(dig(issued, "status"))).not.toBe("paid");

    await test.step("record a cash payment", async () => {
      await openConsole(page, "/finance/invoices");
      const row = page
        .getByRole("grid", { name: "Invoices" })
        .getByRole("row")
        .filter({ hasText: number ?? "" });
      await row.getByRole("button", { name: /^Actions for / }).click();
      await page.getByRole("menuitem", { name: "Record payment" }).click();
      const sheet = page.getByRole("dialog", { name: "Record payment" });
      await pick(page, sheet.getByRole("button", { name: /Received by/ }), "Cash");
      await sheet.getByRole("textbox", { name: /Receipt number/ }).fill(`CASH-${number}`);
      await sheet.getByRole("button", { name: "Record payment" }).click();
      await expect(toastWith(page, /Payment recorded/)).toBeVisible();
      await expect(sheet).toBeHidden();
    });

    await test.step("Finance shows it paid", async () => {
      await openConsole(page, "/finance/invoices");
      const row = page
        .getByRole("grid", { name: "Invoices" })
        .getByRole("row")
        .filter({ hasText: number ?? "" });
      await expect(row).toContainText("Paid");
      const after = await invoiceByDescription(owner.api, description);
      expect(asString(dig(after, "status"))).toBe("paid");
    });

    await test.step("the dashboard's collected figure moved", async () => {
      await openConsole(page, "/");
      const tile = page
        .getByRole("group", { name: "Academy KPIs" })
        .getByRole("link", { name: /Collected this month/ });
      await expect.poll(() => figureOf(tile)).not.toBe(collectedBefore);
    });
  } finally {
    await owner.dispose();
  }
});
