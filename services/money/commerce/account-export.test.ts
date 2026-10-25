import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * Spec 057 V.30, the account export's payments part: the member's invoices with the payments
 * posted on them, their wallet, in minor units with the currency — never another payer's.
 */

let W: World;
let invoiceId: string;

beforeAll(async () => {
  W = await makeWorld("comx");
  const kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Home kit",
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
  await commerce.adjustWallet(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      amountMinor: 5_000,
      source: "make_up",
      reason: "Make-up session credit",
      expiresOn: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10),
    },
    { authData: W.finance },
  );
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
  const paid = await commerce.payWithSplit(
    { idempotencyKey: idem(), orderId: o.id, walletMinor: 4_000, paymentMethodId: null },
    { authData: W.family },
  );
  invoiceId = paid.invoice.id;
});

describe("commerce account export", () => {
  it("holds the payer's invoice with its wallet payment and the wallet", async () => {
    const out = await commerce.accountExportInternal({
      tenantId: W.tenantId,
      userId: W.family.userID,
      exportId: idem(),
    });
    const inv = out.invoices.find((i) => i.id === invoiceId)!;
    expect(inv.total).toEqual({ amountMinor: 18_900, currency: "AED" });
    expect(inv.payments).toEqual([
      expect.objectContaining({ kind: "wallet_payment", amountMinor: 4_000, currency: "AED" }),
    ]);
    expect(out.wallet?.currency).toBe("AED");
    expect(out.wallet?.history.length).toBeGreaterThan(0);
    expect(out.truncated).toBe(false);
  });

  it("another payer's export holds none of it", async () => {
    const out = await commerce.accountExportInternal({
      tenantId: W.tenantId,
      userId: W.family2.userID,
      exportId: idem(),
    });
    expect(out.invoices.map((i) => i.id)).not.toContain(invoiceId);
  });
});
