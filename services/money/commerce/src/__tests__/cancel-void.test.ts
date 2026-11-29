import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * Owner decision 2026-10-18 ("Cancel order: void it automatically"): cancelling an order voids
 * its UNPAID invoice (audited, reason "order cancelled"); a part-paid one is not voided but gets
 * a pending refund request staff act on. A replay changes nothing.
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("cvd");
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

async function openOrder() {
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
}

const cancel = (orderId: string, idempotencyKey = idem()) =>
  commerce.transitionOrders(
    { idempotencyKey, orderIds: [orderId], to: "cancelled", note: "Raised in error" },
    { authData: W.owner },
  );

const invoiceStatus = async (id: string) =>
  (await commerce.invoice({ id }, { authData: W.family })).status;

const refundsFor = async (orderId: string) =>
  (await commerce.adminOrder({ id: orderId }, { authData: W.owner })).refunds;

describe("cancelling an order settles its invoice", () => {
  it("an unpaid invoice is voided, and no refund is raised", async () => {
    const { orderId, invoiceId } = await openOrder();
    expect((await cancel(orderId)).failed).toEqual([]);
    expect(await invoiceStatus(invoiceId)).toBe("void");
    expect(await refundsFor(orderId)).toEqual([]);
  });

  it("a part-paid invoice stays and a pending refund for the paid part waits for staff", async () => {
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
    const { orderId, invoiceId } = await openOrder();
    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId, walletMinor: 4_000, paymentMethodId: null },
      { authData: W.family },
    );
    expect(paid.invoice.status).toBe("partially_paid");

    expect((await cancel(orderId)).failed).toEqual([]);
    expect(await invoiceStatus(invoiceId)).toBe("partially_paid");
    const refunds = await refundsFor(orderId);
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      status: "pending_approval",
      destination: "wallet",
      amount: { amountMinor: 4_000 },
    });
  });

  it("a replay voids once and raises no second refund", async () => {
    const { orderId, invoiceId } = await openOrder();
    const key = idem();
    await cancel(orderId, key);
    await cancel(orderId, key);
    const again = await cancel(orderId); // a fresh key: the order is already cancelled
    expect(again.ok).toEqual([]);
    expect(await invoiceStatus(invoiceId)).toBe("void");
    expect(await refundsFor(orderId)).toEqual([]);
  });
});
