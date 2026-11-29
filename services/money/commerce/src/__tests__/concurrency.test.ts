import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * Audit 1, L5: money that two requests could move at once is serialised (an advisory lock per
 * payer wallet and per invoice, taken before the amounts are read). Promise.all, different
 * Idempotency-Keys: the only lock the old code had was on the same key. Needs the Encore test
 * environment (Postgres).
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("conc");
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

describe("two wallet spends at once never take the wallet below zero", () => {
  it("100.00 of credit, two invoices paid from two devices with 100.00 each: one wins", async () => {
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        amountMinor: 10_000,
        source: "make_up",
        reason: "Make-up credit for the concurrency test",
      },
      { authData: W.finance },
    );
    const [a, b] = [await order(), await order()];
    const pay = (id: string) =>
      commerce.payWithSplit(
        { idempotencyKey: idem(), orderId: id, walletMinor: 10_000, paymentMethodId: null },
        { authData: W.family },
      );
    const results = await Promise.allSettled([pay(a.id), pay(b.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ code: "failed_precondition" });
    const wallet = await commerce.wallet({}, { authData: W.family });
    expect(wallet.balance.amountMinor).toBe(0);
    for (const g of wallet.grants) expect(g.remainingMinor).toBeGreaterThanOrEqual(0);
    const summary = await commerce.adminLedgerSummary({ authData: W.finance });
    for (const x of summary.summaries) expect(x.net.amountMinor).toBe(0);
  });
});

describe("two staff recording the same payment never pay an invoice twice", () => {
  it("both record the whole amount on one invoice with different keys: one wins, the receivable stays at zero", async () => {
    const o = await order();
    const record = (reference: string) =>
      commerce.recordInvoicePayment(
        {
          idempotencyKey: idem(),
          id: o.invoiceId!,
          method: "transfer",
          amountMinor: o.total.amountMinor,
          reference,
        },
        { authData: W.finance },
      );
    const results = await Promise.allSettled([record("TRF-A"), record("TRF-B")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ code: "failed_precondition" });
    const inv = await commerce.invoice({ id: o.invoiceId! }, { authData: W.family });
    expect(inv.amountDue.amountMinor).toBe(0);
    expect(inv.status).toBe("paid");
  });
});

describe("invoice numbers under concurrency (money audit)", () => {
  it("six invoices issued at the same moment get six distinct, consecutive numbers", async () => {
    const orders = await Promise.all(Array.from({ length: 6 }, () => order()));
    const numbers = orders.map((o) => o.invoice!.number);
    expect(new Set(numbers).size).toBe(6);
    const seq = numbers.map((n) => Number(n.split("-").pop())).sort((a, b) => a - b);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBe(seq[i - 1]! + 1);
  });
});
