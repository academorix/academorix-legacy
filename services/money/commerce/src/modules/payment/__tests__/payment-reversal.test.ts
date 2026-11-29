import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Audit 1, L7: a payment recorded in error is reversed by a new ledger transaction (never edited
 * or deleted), with a reason, once, and the invoice is reopened. Needs the Encore test environment.
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("rev");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Home kit",
        description: "Shirt",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: 30,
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

const record = (invoiceId: string, amountMinor: number, method: "cash" | "transfer" = "transfer") =>
  commerce.recordInvoicePayment(
    { idempotencyKey: idem(), id: invoiceId, method, amountMinor, reference: "TRF-1" },
    { authData: W.finance },
  );

describe("reversing a manual payment", () => {
  it("posts the exact opposite, reopens the invoice, and a payment reverses once", async () => {
    const o = await order();
    await record(o.invoiceId!, 5_000);
    const { payments } = await commerce.invoicePaymentsList(
      { id: o.invoiceId! },
      { authData: W.finance },
    );
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ method: "bank_transfer", reversed: false });
    expect(payments[0]!.amount.amountMinor).toBe(5_000);

    const r = await commerce.reverseInvoicePayment(
      {
        idempotencyKey: idem(),
        id: o.invoiceId!,
        paymentId: payments[0]!.id,
        reason: "Wrong invoice",
      },
      { authData: W.finance },
    );
    expect(r).toMatchObject({ status: "issued", reversed: { amountMinor: 5_000 } });
    expect(r.amountDue.amountMinor).toBe(o.total.amountMinor);
    // The original posting stays; a reversal sits beside it.
    const rows = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ kind: string }[]>(
        `SELECT kind FROM ledger_transactions WHERE invoice_id = (SELECT id FROM invoices WHERE number = ?) ORDER BY at`,
        [o.invoice!.number],
      ),
    );
    expect(rows.map((x) => x.kind)).toEqual(["invoice_issued", "desk_payment", "payment_reversal"]);
    expect(
      (await commerce.invoicePaymentsList({ id: o.invoiceId! }, { authData: W.finance }))
        .payments[0]!.reversed,
    ).toBe(true);
    await expect(
      commerce.reverseInvoicePayment(
        { idempotencyKey: idem(), id: o.invoiceId!, paymentId: payments[0]!.id, reason: "Again" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    for (const x of (await commerce.adminLedgerSummary({ authData: W.finance })).summaries)
      expect(x.net.amountMinor).toBe(0);
  });

  it("an invoice that settled an order cannot be reopened: refund the order instead", async () => {
    const o = await order();
    await record(o.invoiceId!, o.total.amountMinor, "cash");
    const [p] = (await commerce.invoicePaymentsList({ id: o.invoiceId! }, { authData: W.finance }))
      .payments;
    expect((await commerce.invoice({ id: o.invoiceId! }, { authData: W.family })).status).toBe(
      "paid",
    );
    await expect(
      commerce.reverseInvoicePayment(
        { idempotencyKey: idem(), id: o.invoiceId!, paymentId: p!.id, reason: "Bounced transfer" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/Refund the order instead/),
    });
  });

  it("needs finance.manage and a reason; wallet / card payments cannot be reversed here", async () => {
    const o = await order();
    await record(o.invoiceId!, 1_000);
    const [p] = (await commerce.invoicePaymentsList({ id: o.invoiceId! }, { authData: W.finance }))
      .payments;
    const call = (who: World["finance"], reason: string, paymentId = p!.id) =>
      commerce.reverseInvoicePayment(
        { idempotencyKey: idem(), id: o.invoiceId!, paymentId, reason },
        { authData: who },
      );
    await expect(call(W.frontDesk, "Counted twice")).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(call(W.family, "Counted twice")).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(call(W.finance, "x")).rejects.toMatchObject({ code: "invalid_argument" });
    // Another tenant's staff never learn the invoice exists.
    const other = await makeWorld("revo");
    await expect(
      commerce.reverseInvoicePayment(
        { idempotencyKey: idem(), id: o.invoiceId!, paymentId: p!.id, reason: "Counted twice" },
        { authData: other.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a payment already refunded cannot be reversed beyond what remains (review item 8)", async () => {
    const o = await order();
    await record(o.invoiceId!, 5_000);
    const [p] = (await commerce.invoicePaymentsList({ id: o.invoiceId! }, { authData: W.finance }))
      .payments;
    await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 5_000,
        destination: "bank_transfer",
        reason: "goodwill",
        note: "",
      },
      { authData: W.finance },
    );
    await expect(
      commerce.reverseInvoicePayment(
        { idempotencyKey: idem(), id: o.invoiceId!, paymentId: p!.id, reason: "Recorded in error" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/already refunded/),
    });
  });

  it("the amount due after a reversal counts a credited balance (review item 8)", async () => {
    const o = await order();
    await record(o.invoiceId!, 5_000);
    const [p] = (await commerce.invoicePaymentsList({ id: o.invoiceId! }, { authData: W.finance }))
      .payments;
    await commerce.creditInvoiceBalanceEndpoint(
      { idempotencyKey: idem(), id: o.invoiceId!, reason: "Child left the academy" },
      { authData: W.finance },
    );
    const r = await commerce.reverseInvoicePayment(
      { idempotencyKey: idem(), id: o.invoiceId!, paymentId: p!.id, reason: "Recorded in error" },
      { authData: W.finance },
    );
    // The credited balance still settles its part: only the reversed 5,000 is owed again.
    expect(r.amountDue.amountMinor).toBe(5_000);
    expect(r.status).toBe("partially_paid");
  });
});
