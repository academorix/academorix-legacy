import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Money audit D-L5: the unpaid balance of a part-paid invoice can be credited — a credit note, the
 * revenue and VAT of the balance reversed, no money moves, the amount due is zero and dunning stops.
 * Needs the Encore test environment.
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("crb");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Term fee",
        description: "x",
        priceMinor: 100_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

const order = () =>
  commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );

describe("crediting the unpaid balance of a part-paid invoice", () => {
  it("1,050.00 invoice, 500.00 paid: the 550.00 balance is credited, the invoice closes, dunning stops", async () => {
    const o = await order();
    expect(o.total.amountMinor).toBe(105_000);
    await commerce.recordInvoicePayment(
      {
        idempotencyKey: idem(),
        id: o.invoiceId!,
        method: "transfer",
        amountMinor: 50_000,
        reference: "TRF-500",
      },
      { authData: W.finance },
    );
    const r = await commerce.creditInvoiceBalanceEndpoint(
      { idempotencyKey: idem(), id: o.invoiceId!, reason: "Child left the academy" },
      { authData: W.finance },
    );
    expect(r.balance.amountMinor).toBe(55_000);
    expect(r.creditNoteId).toMatch(/^crn_/);
    expect(r.status).toBe("paid");
    const inv = await commerce.invoice({ id: o.invoiceId! }, { authData: W.family });
    expect(inv.amountDue.amountMinor).toBe(0);
    // The 500.00 actually paid stays refundable; the credited 550.00 is not money anyone paid.
    const refundable = (await commerce.adminOrder({ id: o.id }, { authData: W.owner })).refundable;
    expect(refundable.amountMinor).toBe(50_000);
    // Dunning takes no step on a closed invoice.
    await commerce.runDunning({ day: "2099-01-01", tenantIds: [W.tenantId] });
    const steps = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT count(*)::text AS n FROM dunning_steps WHERE invoice_id = (SELECT id FROM invoices WHERE number = ?)`,
        [o.invoice!.number],
      ),
    );
    expect(steps[0]!.n).toBe("0");
    for (const x of (await commerce.adminLedgerSummary({ authData: W.finance })).summaries)
      expect(x.net.amountMinor).toBe(0);
    // A second credit has nothing left to credit.
    await expect(
      commerce.creditInvoiceBalanceEndpoint(
        { idempotencyKey: idem(), id: o.invoiceId!, reason: "Again for the same child" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("an invoice with nothing paid is voided; a reason and finance.manage are required", async () => {
    const o = await order();
    await expect(
      commerce.creditInvoiceBalanceEndpoint(
        { idempotencyKey: idem(), id: o.invoiceId!, reason: "x" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      commerce.creditInvoiceBalanceEndpoint(
        { idempotencyKey: idem(), id: o.invoiceId!, reason: "Cancelled before paying" },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const r = await commerce.creditInvoiceBalanceEndpoint(
      { idempotencyKey: idem(), id: o.invoiceId!, reason: "Cancelled before paying" },
      { authData: W.finance },
    );
    expect(r).toMatchObject({ creditNoteId: null, status: "void" });
  });
});

describe("instalment plans are not offered (J-L4)", () => {
  it("creating one is refused with a stable code and the settings answer says so", async () => {
    const o = await order();
    await expect(
      commerce.createPaymentPlan(
        {
          idempotencyKey: idem(),
          invoiceId: o.invoiceId!,
          count: 3,
          firstDueOn: "2099-01-01",
          interval: "monthly",
          autopay: false,
        },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/not available yet/),
    });
    expect((await commerce.commerceSettings({ authData: W.finance })).can.instalments).toBe(false);
  });
});
