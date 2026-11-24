import { asArray, asString, dig, expectOk, apiAs, type LiveApi } from "../support/live/api";
import { ELITE, staff } from "../support/live/personas";
import { expect, test } from "../support/live/test";
import { fillDate, openConsole, pick, toastWith } from "../support/live/ui";

/*
 * J10 — the owner sets up a fee plan and then bills at the desk (ACA-2015, the Oryx pilot path):
 * create a monthly plan in the console (Fee plans drawer), see it from the API, then raise a desk
 * invoice for it. The plan and the invoice are verified against the real ledger, not the screen.
 */

test.use({ persona: "owner" });

async function planByName(api: LiveApi, name: string) {
  const r = expectOk(await api.get("/commerce/plans"), "GET /commerce/plans");
  return asArray(dig(r, "plans")).find((p) => asString(dig(p, "name")) === name);
}

async function invoiceByDescription(api: LiveApi, description: string) {
  const r = expectOk(await api.get("/commerce/admin/invoices"), "GET /commerce/admin/invoices");
  return asArray(dig(r, "invoices")).find((inv) =>
    asArray(dig(inv, "lines")).some((l) => asString(dig(l, "description")) === description),
  );
}

test("create a fee plan → it is offered by the API → raise a desk invoice for its price", async ({
  page,
}) => {
  const owner = await apiAs(staff.owner.email, ELITE); // an independent read of the ledger
  try {
    const name = `E2E monthly training ${Date.now().toString(36)}`;
    const priceMajor = 275;
    const due = new Date(Date.now() + 14 * 86_400_000);

    await test.step("create the plan in the Fee plans drawer", async () => {
      await openConsole(page, "/finance/memberships/fee-plans");
      await page.getByRole("button", { name: "New fee plan" }).click();
      const flow = page.getByRole("dialog", { name: "New fee plan" });
      await flow.getByRole("textbox", { name: /Plan name/ }).fill(name);
      await pick(page, flow.getByRole("button", { name: /Billed/ }).first(), "Monthly");
      await flow.getByRole("textbox", { name: /Price/ }).fill(String(priceMajor));
      await flow.getByRole("button", { name: "Create plan", exact: true }).click();
      await expect(flow).toBeHidden();
      await expect(toastWith(page, /created/)).toBeVisible();
    });

    const plan = await planByName(owner.api, name);
    expect(plan, "the new plan is in the price list").toBeTruthy();
    expect(asString(dig(plan, "cadence"))).toBe("monthly");
    expect(dig(plan, "price", "amountMinor")).toBe(priceMajor * 100);
    expect(dig(plan, "active")).toBe(true);

    await test.step("the plan shows in the list", async () => {
      await openConsole(page, "/finance/memberships/fee-plans");
      await expect(
        page.getByRole("grid", { name: "Fee plans" }).getByRole("row").filter({ hasText: name }),
      ).toBeVisible();
    });

    await test.step("raise a desk invoice for the plan's price", async () => {
      await openConsole(page, "/finance/invoices");
      await page.getByRole("button", { name: "New invoice" }).click();
      const flow = page.getByRole("dialog", { name: "New invoice" });
      await pick(
        page,
        flow.getByRole("button", { name: /Athlete\*/ }).first(),
        /^Adam Al Mansoori/,
      );
      await flow.getByRole("textbox", { name: /Line description/ }).fill(name);
      await flow.getByRole("textbox", { name: /Amount/ }).fill(String(priceMajor));
      await fillDate(flow.getByRole("group", { name: /Due on/ }), due);
      await flow.getByRole("button", { name: "Continue" }).click();
      const hint = flow.getByText(/Nothing is saved until you press/);
      await expect(hint).toBeVisible();
      const label = /press “(.+?)”/.exec((await hint.textContent()) ?? "")?.[1];
      await flow.getByRole("button", { name: label ?? "", exact: true }).click();
      await expect(flow).toBeHidden();
      await expect(toastWith(page, /issued/)).toBeVisible();
    });

    const invoice = await invoiceByDescription(owner.api, name);
    expect(invoice, "the desk invoice is in the ledger").toBeTruthy();
    expect(dig(invoice, "total", "amountMinor")).toBe(priceMajor * 100);
    expect(asString(dig(invoice, "status"))).not.toBe("paid");
  } finally {
    await owner.dispose();
  }
});
