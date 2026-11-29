import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * Money audit J-L7: an academy whose trial lapsed (read-only) or that is suspended is never stopped
 * from RECEIVING money — families pay existing invoices, staff record a payment and issue a refund —
 * while setting things up (products, new orders) stays refused. Needs the Encore test environment.
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("susm");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Home kit",
        description: "Shirt",
        priceMinor: 10_000,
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

for (const [label, patch] of [
  ["read-only (trial lapsed)", { tenantReadOnly: true }],
  ["suspended", { tenantStatus: "suspended" as const }],
] as const) {
  describe(`while the academy is ${label}`, () => {
    const as = <T extends object>(a: T) => ({ ...a, ...patch });

    it("families can still see and pay an existing invoice; staff can record a payment and refund it", async () => {
      const o = await order();
      const quote = await commerce.paymentQuote({ orderId: o.id }, { authData: as(W.family) });
      expect(quote.amountDue.amountMinor).toBe(10_500);
      const paid = await commerce.payWithSplit(
        { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
        { authData: as(W.family) },
      );
      expect(paid.byCard.amountMinor).toBe(10_500);

      const o2 = await order();
      await commerce.recordInvoicePayment(
        {
          idempotencyKey: idem(),
          id: o2.invoiceId!,
          method: "cash",
          amountMinor: 10_500,
          reference: "R-1",
        },
        { authData: as(W.finance) },
      );
      const refund = await commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: o2.id,
          amountMinor: 1_050,
          destination: "original",
          reason: "goodwill",
          note: "",
        },
        { authData: as(W.finance) },
      );
      expect(refund.status).toBe("processed");
    });

    it("setting things up is still refused", async () => {
      await expect(
        commerce.upsertProduct(
          {
            idempotencyKey: idem(),
            kind: "kit",
            name: "New kit",
            description: "x",
            priceMinor: 1_000,
            currency: "AED",
            returnWindowDays: null,
            variants: [],
            sessions: null,
            active: true,
          },
          { authData: as(W.owner) },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    });
  });
}
