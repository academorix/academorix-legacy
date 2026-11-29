import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * The live pay state of invoices by id (internal): what people shows on an offer's "Pay now" instead of the
 * amount stored when the offer was accepted. Whole minor units, the paid state moves with payments, an id that is
 * not an invoice of the academy is left out.
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("ips");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training kit",
        description: "Shirt + shorts",
        priceMinor: 18_000,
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

const openOrder = async () => {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  return { orderId: o.id, invoiceId: o.invoice!.id };
};

const stateOf = async (invoiceId: string) =>
  (await commerce.invoicePayStates({ invoiceIds: [invoiceId] }, { authData: W.owner })).invoices;

describe("invoice pay states", () => {
  it("an unpaid invoice owes its whole total, a part-paid one the rest, and the route is /pay/<id>", async () => {
    const { orderId, invoiceId } = await openOrder();
    const [fresh] = await stateOf(invoiceId);
    expect(fresh).toMatchObject({
      invoiceId,
      amountDue: { amountMinor: expect.any(Number), currency: "AED" },
      payPath: `/pay/${invoiceId}`,
    });
    const total = fresh!.amountDue.amountMinor;
    expect(Number.isInteger(total)).toBe(true);
    expect(total).toBeGreaterThan(4_000);
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        amountMinor: 5_000,
        source: "manual_adjustment",
        reason: "Goodwill credit",
        expiresOn: null,
      },
      { authData: W.finance },
    );
    await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId, walletMinor: 4_000, paymentMethodId: null },
      { authData: W.family },
    );
    const [after] = await stateOf(invoiceId);
    expect(after!.status).toBe("partially_paid");
    expect(after!.amountDue.amountMinor).toBe(total - 4_000);
  });

  it("an id that is not an invoice of this academy is left out, an empty list answers empty", async () => {
    const { invoiceId } = await openOrder();
    const ids = [invoiceId, newPublicId("invoice")];
    const r = await commerce.invoicePayStates({ invoiceIds: ids }, { authData: W.owner });
    expect(r.invoices.map((i) => i.invoiceId)).toEqual([invoiceId]);
    expect(
      (await commerce.invoicePayStates({ invoiceIds: [] }, { authData: W.owner })).invoices,
    ).toEqual([]);
  });

  it("a void invoice owes nothing, whatever its total", async () => {
    const { orderId, invoiceId } = await openOrder();
    await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [orderId], to: "cancelled", note: "Raised in error" },
      { authData: W.owner },
    );
    const [v] = await stateOf(invoiceId);
    expect(v!.status).toBe("void");
    expect(v!.amountDue.amountMinor).toBe(0);
  });
});
