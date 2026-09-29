import { parseZatcaQr } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../lib/testing";
import { getOrm } from "./orm";
import { signStripePayload } from "./stripe";
import { makeWorld, type World } from "./test-world";
import { handleStripeWebhook } from "./webhook";

/*
 * Ported from packages/api/src/fixtures/commerce.test.ts + desk-payment.test.ts: VAT by entity,
 * orders → invoice → wallet/card split, signed Stripe webhooks (fake signer, recorded payloads),
 * refunds (threshold, four eyes, never more than paid, credit notes), wallet credit (FIFO,
 * expiry), desk payments, promo codes, instalments, returns, dunning, durable idempotency.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

function recorded(type: string, object: Record<string, unknown>) {
  return JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    object: "event",
    type,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object },
  });
}

async function webhook(body: string) {
  return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
}

async function sql<T>(w: World, q: string, params: unknown[] = []): Promise<T[]> {
  return withTenant(await getOrm(), w.owner, (em) => em.execute<T[]>(q, params));
}

let W: World;
let kit: string;
let pack: string;

beforeAll(async () => {
  W = await makeWorld("com");
  const p = (b: Partial<Parameters<typeof commerce.upsertProduct>[0]>) =>
    commerce.upsertProduct(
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
        ...b,
      },
      { authData: W.owner },
    );
  kit = (await p({})).id;
  pack = (
    await p({ kind: "session_pack", name: "10-session pack", priceMinor: 120_000, sessions: 10 })
  ).id;
});

async function order(
  lines: { productId: string; quantity: number; athleteId?: string }[],
  extra: Record<string, unknown> = {},
  scopeId = W.dubai.id,
) {
  return commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId,
      lines,
      submit: true,
      ...extra,
    },
    { authData: W.owner },
  );
}

describe("VAT by the scope's business entity", () => {
  it("a Dubai order bills in AED at 5% (line-level VAT, totals = Σ lines)", async () => {
    const o = await order([{ productId: kit, quantity: 2 }]);
    expect(o.currency).toBe("AED");
    expect(o.subtotal.amountMinor).toBe(36_000);
    expect(o.tax.amountMinor).toBe(1_800);
    expect(o.total.amountMinor).toBe(37_800);
    expect(o.status).toBe("pending_payment");
    expect(o.invoice?.amountDue.amountMinor).toBe(37_800);
  });

  it("a Riyadh order bills through the KSA entity at 15% with ZATCA data + QR TLV", async () => {
    await commerce
      .upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "camp",
          name: "Swim camp",
          description: "4 days",
          priceMinor: 80_000,
          currency: "SAR",
          returnWindowDays: null,
          variants: [],
          sessions: null,
          active: true,
        },
        { authData: W.owner },
      )
      .then(async (camp) => {
        const o = await order([{ productId: camp.id, quantity: 1 }], {}, W.riyadh.id);
        expect(o.currency).toBe("SAR");
        expect(o.tax.amountMinor).toBe(12_000);
        const z = await commerce.zatcaPreview({ invoiceId: o.invoiceId! }, { authData: W.owner });
        expect(z.data?.totals.total).toBe("920.00");
        const qr = parseZatcaQr(z.data!.qr);
        expect(qr.get(2)).toBe("310122393500003");
        expect(qr.get(4)).toBe("920.00");
        expect(qr.get(5)).toBe("120.00");
        expect(z.ready).toBe(false); // no national address on the ZATCA profile yet
      });
  });

  it("a product priced in another currency than the branch bills in is refused", async () => {
    await expect(order([{ productId: kit, quantity: 1 }], {}, W.riyadh.id)).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });
});

describe("paying: wallet credit first (FIFO by expiry), the rest by card via a signed webhook", () => {
  it("splits, settles on payment_intent.succeeded, and ignores a redelivery", async () => {
    // Two lots: the later-expiring one granted first.
    const later = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const sooner = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        amountMinor: 5_000,
        source: "make_up",
        reason: "Make-up session credit",
        expiresOn: later,
      },
      { authData: W.finance },
    );
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        amountMinor: 3_000,
        source: "promo",
        reason: "Referral promo credit",
        expiresOn: sooner,
      },
      { authData: W.finance },
    );
    const o = await order([{ productId: kit, quantity: 1 }]);
    const quote = await commerce.paymentQuote({ orderId: o.id }, { authData: W.family });
    expect(quote.walletUsable.amountMinor).toBeGreaterThanOrEqual(8_000);

    const paid = await commerce.payWithSplit(
      { idempotencyKey: idem(), orderId: o.id, walletMinor: 4_000, paymentMethodId: null },
      { authData: W.family },
    );
    expect(paid.fromWallet.amountMinor).toBe(4_000);
    expect(paid.byCard.amountMinor).toBe(18_900 - 4_000);
    expect(paid.invoice.status).toBe("partially_paid");
    expect(paid.paymentIntent?.providerRef).toMatch(/^pi_fake_/);

    const wallet = await commerce.wallet({}, { authData: W.family });
    const soonLot = wallet.grants.find((g) => g.expiresOn === sooner)!;
    const lateLot = wallet.grants.find((g) => g.expiresOn === later)!;
    expect(soonLot.remainingMinor).toBe(0); // consumed first
    expect(lateLot.remainingMinor).toBe(4_000);

    const body = recorded("payment_intent.succeeded", {
      id: paid.paymentIntent!.providerRef,
      object: "payment_intent",
      amount: 14_900,
      currency: "aed",
      status: "succeeded",
      metadata: { tenant_id: W.tenantId, invoice_id: paid.invoice.id },
    });
    expect(await webhook(body)).toEqual({ status: 200, outcome: "applied" });
    expect(await webhook(body)).toEqual({ status: 200, outcome: "duplicate" });

    const after = await commerce.order({ id: o.id }, { authData: W.family });
    expect(after.status).toBe("paid");
    expect(after.invoice?.amountDue.amountMinor).toBe(0);
    expect(after.paidByCard.amountMinor).toBe(14_900);
    expect(after.paidFromWallet.amountMinor).toBe(4_000);
    const posted = await sql<{ n: string }>(
      W,
      `SELECT COUNT(*)::text AS n FROM ledger_transactions WHERE invoice_id = ? AND kind = 'card_payment'`,
      [(await import("@academorix/db")).fromPublicId("invoice", paid.invoice.id)],
    );
    expect(posted[0]!.n).toBe("1");
  });

  it("refuses an unsigned, tampered or stale webhook (untrusted until verified)", async () => {
    const body = recorded("payment_intent.succeeded", {
      id: "pi_x",
      amount: 1,
      metadata: { tenant_id: W.tenantId },
    });
    expect(await handleStripeWebhook(body, undefined, SECRET)).toMatchObject({ status: 400 });
    expect(
      await handleStripeWebhook(`${body} `, signStripePayload(body, SECRET), SECRET),
    ).toMatchObject({ status: 400, error: "signature mismatch" });
    const old = signStripePayload(body, SECRET, new Date(Date.now() - 3_600_000));
    expect(await handleStripeWebhook(body, old, SECRET)).toMatchObject({
      status: 400,
      error: "timestamp outside tolerance",
    });
    expect(
      await handleStripeWebhook(body, signStripePayload(body, SECRET), undefined),
    ).toMatchObject({ status: 503 });
  });

  it("another family can't see or pay the invoice (not_found)", async () => {
    const o = await order([{ productId: kit, quantity: 1 }]);
    await expect(commerce.order({ id: o.id }, { authData: W.family2 })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      commerce.payWithSplit(
        { idempotencyKey: idem(), orderId: o.id, walletMinor: 0, paymentMethodId: null },
        { authData: W.family2 },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("desk payments", () => {
  it("front desk settles the whole amount in cash; the order is paid at the desk", async () => {
    const o = await order([{ productId: kit, quantity: 1 }]);
    const v = await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "cash", reference: "R-0042" },
      { authData: W.frontDesk },
    );
    expect(v.status).toBe("paid");
    expect(v.paidAtDesk?.amountMinor).toBe(18_900);
    expect(v.invoice?.amountDue.amountMinor).toBe(0);
    const cash = await sql<{ s: string }>(
      W,
      `SELECT SUM(amount_minor)::text AS s FROM ledger_entries WHERE account = 'cash_desk'`,
    );
    expect(Number(cash[0]!.s)).toBeGreaterThanOrEqual(18_900);
    await expect(
      commerce.recordDeskPayment(
        { idempotencyKey: idem(), id: o.id, method: "cash", reference: "R-0043" },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a family can't record a desk payment", async () => {
    const o = await order([{ productId: kit, quantity: 1 }]);
    await expect(
      commerce.recordDeskPayment(
        { idempotencyKey: idem(), id: o.id, method: "card_terminal", reference: "T-1" },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("refunds: threshold, four eyes, never more than paid, credit notes", () => {
  async function paidOrder(qty = 1, productId = kit) {
    const o = await order([{ productId, quantity: qty }]);
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "card_terminal", reference: `T-${qty}` },
      { authData: W.frontDesk },
    );
    return o;
  }

  it("staff under the threshold: processed at once, credit note reverses VAT, order partially refunded", async () => {
    const o = await paidOrder(1);
    const r = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 10_500,
        destination: "wallet",
        reason: "goodwill",
        note: "Goodwill",
      },
      { authData: W.finance },
    );
    expect(r.status).toBe("processed");
    expect(r.creditNote?.net.amountMinor).toBe(10_000);
    expect(r.creditNote?.tax.amountMinor).toBe(500);
    const v = await commerce.adminOrder({ id: o.id }, { authData: W.owner });
    expect(v.status).toBe("partially_refunded");
    expect(v.refundable.amountMinor).toBe(18_900 - 10_500);
  });

  it("never more than paid (less earlier refunds)", async () => {
    const o = await paidOrder(1);
    await expect(
      commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: o.id,
          amountMinor: 18_901,
          destination: "card",
          reason: "other",
          note: "",
        },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("over the threshold waits; the requester can't approve; another approver can", async () => {
    const o = await paidOrder(4, kit); // 75,600
    const r = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 60_000,
        destination: "card",
        reason: "billing_error",
        note: "Charged twice",
      },
      { authData: W.finance },
    );
    expect(r.status).toBe("pending_approval");
    const self = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [r.id], approve: true },
      { authData: W.finance },
    );
    expect(self.failed[0]?.message).toMatch(/Someone else must approve/);
    const other = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [r.id], approve: true },
      { authData: W.owner },
    );
    expect(other.ok).toEqual([r.id]);
    const list = await commerce.adminRefunds({}, { authData: W.owner });
    expect(list.refunds.find((x) => x.id === r.id)?.status).toBe("processed");
  });

  it("a family's request always waits for approval", async () => {
    const o = await paidOrder(1);
    const r = await commerce.requestRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 1_000,
        destination: "wallet",
        reason: "other",
        note: "Wrong size",
      },
      { authData: W.family },
    );
    expect(r.status).toBe("pending_approval");
  });
});

describe("wallet credit expiry (breakage) and durable idempotency", () => {
  it("expired remainder is posted to breakage once", async () => {
    const soon = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family2.userID,
        amountMinor: 2_500,
        source: "promo",
        reason: "Expiring promo credit",
        expiresOn: soon,
      },
      { authData: W.finance },
    );
    const later = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const first = await commerce.runCreditExpiry({ day: later });
    expect(first.expired).toBeGreaterThanOrEqual(1);
    const w = await commerce.wallet({}, { authData: W.family2 });
    expect(w.balance.amountMinor).toBe(0);
    const again = await commerce.runCreditExpiry({ day: later });
    expect(again.expired).toBe(0);
  });

  it("the same Idempotency-Key replays (no second posting); reused for another body it is refused", async () => {
    const key = idem();
    const body = {
      idempotencyKey: key,
      payerUserId: W.family2.userID,
      amountMinor: 1_000,
      source: "manual_adjustment" as const,
      reason: "Manual goodwill credit",
    };
    const a = await commerce.adjustWallet(body, { authData: W.finance });
    const b = await commerce.adjustWallet(body, { authData: W.finance });
    expect(b.id).toBe(a.id);
    expect(b.amount).toEqual(a.amount);
    expect(a.amount.amountMinor).toBe(1_000);
    await expect(
      commerce.adjustWallet({ ...body, amountMinor: 2_000 }, { authData: W.finance }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("promo codes, instalments, returns, dunning", () => {
  it("a promo code discounts eligible lines and respects its per-payer limit", async () => {
    await commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: "Kit 10%",
        code: "kit10",
        kind: "percent",
        value: 1_000,
        currency: null,
        appliesTo: ["kit"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: 1,
        minSubtotalMinor: 0,
        active: true,
      },
      { authData: W.owner },
    );
    const o = await order(
      [
        { productId: kit, quantity: 1 },
        { productId: pack, quantity: 1 },
      ],
      { promoCode: "KIT10" },
    );
    expect(o.discount.amountMinor).toBe(1_800);
    expect(o.promoCode).toBe("KIT10");
    await expect(
      order([{ productId: kit, quantity: 1 }], { promoCode: "KIT10" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("an instalment plan splits the amount due exactly", async () => {
    const o = await order([{ productId: pack, quantity: 1 }]); // 126,000
    const plan = await commerce.createPaymentPlan(
      {
        idempotencyKey: idem(),
        invoiceId: o.invoiceId!,
        count: 3,
        firstDueOn: "2026-11-01",
        interval: "monthly",
        autopay: false,
      },
      { authData: W.finance },
    );
    expect(plan.instalments.map((i) => i.amount.amountMinor)).toEqual([42_000, 42_000, 42_000]);
    expect(plan.instalments.map((i) => i.dueOn)).toEqual([
      "2026-11-01",
      "2026-12-01",
      "2027-01-01",
    ]);
  });

  it("kit return: request in window → approve → receive → refunded (pre-approved card refund)", async () => {
    const o = await order([{ productId: kit, quantity: 2 }]);
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "card_terminal", reference: "T-R" },
      { authData: W.frontDesk },
    );
    await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [o.id], to: "fulfilled" },
      { authData: W.frontDesk },
    );
    const r = await commerce.requestReturn(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        lineId: o.lines[0]!.id,
        quantity: 1,
        reason: "wrong_size",
        resolution: "refund",
        note: "Too small",
      },
      { authData: W.family },
    );
    for (const to of ["approved", "received", "refunded"])
      expect(
        (
          await commerce.advanceReturns(
            { idempotencyKey: idem(), returnIds: [r.id], to },
            { authData: W.frontDesk },
          )
        ).ok,
      ).toEqual([r.id]);
    const v = await commerce.adminOrder({ id: o.id }, { authData: W.owner });
    expect(v.refunded.amountMinor).toBe(18_900);
    expect(v.status).toBe("partially_refunded");
  });

  it("dunning marks overdue invoices and takes each step once", async () => {
    const o = await order([{ productId: kit, quantity: 1 }]);
    const due = o.invoice!.dueOn;
    const day = new Date(Date.parse(`${due}T00:00:00Z`) + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const r1 = await commerce.runDunning({ day });
    expect(r1.stepsTaken).toBeGreaterThanOrEqual(1);
    const inv = await commerce.invoice({ id: o.invoiceId! }, { authData: W.family });
    expect(inv.status).toBe("overdue");
    const r2 = await commerce.runDunning({ day });
    expect(r2.stepsTaken).toBe(0);
  });
});
