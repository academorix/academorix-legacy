import { parseZatcaQr } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { signStripePayload } from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook.action";
import { overrideInstalmentPlans } from "../services/instalments.service";

/*
 * Ported from the retired fixture adapter's commerce tests + desk-payment.test.ts: VAT by entity,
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
  overrideInstalmentPlans(true); // plans are refused by default (money audit J-L4)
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

  // Ported from the retired fixture adapter's desk-payment tests (card terminal, reference, replay).
  it("a card-terminal payment needs a reference, replays safely and leaves the ledger balanced", async () => {
    const o = await order([{ productId: kit, quantity: 1 }]);
    await expect(
      commerce.recordDeskPayment(
        { idempotencyKey: idem(), id: o.id, method: "card_terminal", reference: "" },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const body = {
      idempotencyKey: idem(),
      id: o.id,
      method: "card_terminal" as const,
      reference: "AUTH 482913",
    };
    const paid = await commerce.recordDeskPayment(body, { authData: W.frontDesk });
    expect(paid.status).toBe("paid");
    expect(paid.invoice?.status).toBe("paid");
    expect(paid.refundable.amountMinor).toBe(paid.paidAtDesk?.amountMinor);
    expect(paid.can.takePayment).toBe(false);
    expect((await commerce.recordDeskPayment(body, { authData: W.frontDesk })).status).toBe("paid");
    const summary = await commerce.adminLedgerSummary({ authData: W.finance });
    for (const x of summary.summaries) expect(x.net.amountMinor).toBe(0);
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
        destination: "original", // the terminal payment's way back (a card refund needs a card capture)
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
    // A replayed cron run (same day, same tenant) replays its result — no second breakage.
    const breakage = async () =>
      Number(
        (
          await withTenant(await getOrm(), W.owner, (em) =>
            em.execute<{ s: string }[]>(
              `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = 'breakage'`,
            ),
          )
        )[0]!.s,
      );
    const posted = await breakage();
    const again = await commerce.runCreditExpiry({ day: later });
    expect(again.expired).toBe(first.expired);
    expect(await breakage()).toBe(posted);
    expect((await commerce.wallet({}, { authData: W.family2 })).balance.amountMinor).toBe(0);
    // The next day is a new run: nothing left to expire.
    const next = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);
    expect((await commerce.runCreditExpiry({ day: next })).expired).toBe(0);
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
    // Next year's 1 November: never in the past, and the third instalment still crosses a year.
    const year = new Date().getUTCFullYear() + 1;
    const plan = await commerce.createPaymentPlan(
      {
        idempotencyKey: idem(),
        invoiceId: o.invoiceId!,
        count: 3,
        firstDueOn: `${year}-11-01`,
        interval: "monthly",
        autopay: false,
      },
      { authData: W.finance },
    );
    expect(plan.instalments.map((i) => i.amount.amountMinor)).toEqual([42_000, 42_000, 42_000]);
    expect(plan.instalments.map((i) => i.dueOn)).toEqual([
      `${year}-11-01`,
      `${year}-12-01`,
      `${year + 1}-01-01`,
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
    const r1 = await commerce.runDunning({ day, tenantIds: [W.tenantId] });
    expect(r1.stepsTaken).toBeGreaterThanOrEqual(1);
    const inv = await commerce.invoice({ id: o.invoiceId! }, { authData: W.family });
    expect(inv.status).toBe("overdue");
    const steps = () =>
      sql<{ n: string }>(
        W,
        `SELECT count(*)::text AS n FROM dunning_steps WHERE invoice_id = (SELECT id FROM invoices WHERE number = ?)`,
        [inv.number],
      ).then((r) => Number(r[0]!.n));
    const taken = await steps();
    expect(taken).toBeGreaterThanOrEqual(1);
    // A replayed cron run (same day, same tenant) replays its result — no step taken twice.
    const r2 = await commerce.runDunning({ day, tenantIds: [W.tenantId] });
    expect(r2.stepsTaken).toBe(r1.stepsTaken);
    expect(await steps()).toBe(taken);
  });
});

// Remaining behaviours from the retired fixture adapter's commerce tests (fixture-removal audit).
describe("wallet adjustments, orders, cards, discounts and settings (fixture parity)", () => {
  const codeOf = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
    );

  it("manual adjustments need wallet.adjust, a reason, and never go below zero; the wallet is the ledger", async () => {
    const args = {
      payerUserId: W.family2.userID,
      amountMinor: 1_000,
      source: "manual_adjustment" as const,
      reason: "Goodwill for the rain-out",
    };
    expect(
      await codeOf(
        commerce.adjustWallet({ ...args, idempotencyKey: idem() }, { authData: W.frontDesk }),
      ),
    ).toBe("permission_denied");
    expect(
      await codeOf(
        commerce.adjustWallet(
          { ...args, idempotencyKey: idem(), reason: "x" },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await codeOf(
        commerce.adjustWallet(
          { ...args, idempotencyKey: idem(), amountMinor: -9_999_999 },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const before = (
      await commerce.adminWallet({ payerUserId: W.family2.userID }, { authData: W.owner })
    ).balance.amountMinor;
    await commerce.adjustWallet({ ...args, idempotencyKey: idem() }, { authData: W.owner });
    await commerce.adjustWallet(
      {
        ...args,
        idempotencyKey: idem(),
        amountMinor: -500,
        reason: "Correction of duplicate credit",
      },
      { authData: W.owner },
    );
    const w = await commerce.wallet({}, { authData: W.family2 });
    expect(w.balance.amountMinor).toBe(before + 500);
    expect(w.usable.amountMinor).toBe(
      w.grants.filter((g) => !g.expired).reduce((s, g) => s + g.remainingMinor, 0),
    );
    expect(w.history[0]!.balanceAfter.amountMinor).toBe(w.balance.amountMinor);
    // the breakage test above expired a lot: it is in the history and out of `usable`
    expect(w.history.some((h) => h.kind === "credit_expiry")).toBe(true);
  });

  it("the family sees its orders with a status timeline; another family doesn't", async () => {
    const o = await order([{ productId: kit, quantity: 1 }]);
    const mine = await commerce.myOrders({}, { authData: W.family });
    expect(mine.orders.map((r) => r.id)).toContain(o.id);
    const theirs = await commerce.myOrders({}, { authData: W.family2 });
    expect(theirs.orders.map((r) => r.id)).not.toContain(o.id);
    const v = await commerce.order({ id: o.id }, { authData: W.family });
    expect(v.timeline.length).toBeGreaterThanOrEqual(1);
  });

  it("quotes a draft with VAT per line, refuses bad lines with field errors, and guards manual transitions", async () => {
    const shirt = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training shirt",
        description: "Sized",
        priceMinor: 9_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: ["YM", "YL"],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    );
    const q = await commerce.quoteOrder(
      {
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [
          { productId: shirt.id, variant: "YM", quantity: 1 },
          { productId: pack, quantity: 1 },
        ],
      },
      { authData: W.owner },
    );
    expect(q.problems).toEqual([]);
    expect(q.tax.amountMinor).toBe(q.lines.reduce((s, l) => s + l.tax.amountMinor, 0));
    expect(q.total.amountMinor).toBe(
      q.subtotal.amountMinor - q.discount.amountMinor + q.tax.amountMinor,
    );
    expect(q.issuer?.regime.rateBps).toBe(500);
    await expect(
      commerce.quoteOrder(
        {
          payerUserId: W.family.userID,
          scopeId: W.dubai.id,
          lines: [{ productId: shirt.id, quantity: 0 }],
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const bad = await commerce.quoteOrder(
      {
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: shirt.id, quantity: 1 }],
      },
      { authData: W.owner },
    );
    expect(bad.problems.map((p) => p.field)).toEqual(["lines.0.variant"]);

    const o = await order([{ productId: kit, quantity: 1 }]);
    const r = await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [o.id], to: "fulfilled" },
      { authData: W.owner },
    );
    expect(r.ok).toEqual([]); // unpaid: the bulk reports the failure, nothing moved
    expect((await commerce.adminOrder({ id: o.id }, { authData: W.owner })).status).toBe(
      "pending_payment",
    );
    expect(
      await codeOf(
        commerce.transitionOrders(
          { idempotencyKey: idem(), orderIds: [o.id], to: "refunded" },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("front desk can't approve refunds or void invoices; families can't void", async () => {
    const o = await order([{ productId: kit, quantity: 4 }]);
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "card_terminal", reference: "T-FD" },
      { authData: W.frontDesk },
    );
    const r = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 60_000,
        destination: "original", // the terminal payment's way back (a card refund needs a card capture)
        reason: "billing_error",
        note: "Charged twice",
      },
      { authData: W.finance },
    );
    expect(r.status).toBe("pending_approval");
    expect(
      await codeOf(
        commerce.decideRefunds(
          { idempotencyKey: idem(), refundIds: [r.id], approve: true },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    const open = await order([{ productId: kit, quantity: 1 }]);
    for (const who of [W.family, W.frontDesk])
      expect(
        await codeOf(
          commerce.voidInvoices(
            { idempotencyKey: idem(), invoiceIds: [open.invoiceId!], reason: "Dup" },
            { authData: who },
          ),
        ),
      ).toBe("permission_denied");
  });

  it("families can only return kit inside the window (a camp has none)", async () => {
    const camp = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "camp",
        name: "Winter camp",
        description: "5 days",
        priceMinor: 50_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    );
    const o = await order([{ productId: camp.id, quantity: 1 }]);
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "cash", reference: "R-CAMP" },
      { authData: W.frontDesk },
    );
    await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [o.id], to: "fulfilled" },
      { authData: W.frontDesk },
    );
    expect(
      await codeOf(
        commerce.requestReturn(
          {
            idempotencyKey: idem(),
            orderId: o.id,
            lineId: o.lines[0]!.id,
            quantity: 1,
            reason: "other",
            resolution: "refund",
            note: "",
          },
          { authData: W.family },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("stores only brand / last 4 / expiry + provider ref; one default; one autopay", async () => {
    // Autopay is off by default (money audit, B1): the academy turns it on first.
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "payments.autopay.allowed", value: true },
      { authData: W.owner },
    );
    const card = {
      provider: "stripe" as const,
      brand: "visa",
      last4: "12",
      expMonth: 1,
      expYear: 2031,
      providerRef: "pm_test_visa",
    };
    expect(
      await codeOf(
        commerce.addPaymentMethod({ ...card, idempotencyKey: idem() }, { authData: W.family2 }),
      ),
    ).toBe("invalid_argument");
    const first = await commerce.addPaymentMethod(
      { ...card, idempotencyKey: idem(), last4: "4242" },
      { authData: W.family2 },
    );
    const pm = await commerce.addPaymentMethod(
      {
        ...card,
        idempotencyKey: idem(),
        brand: "mastercard",
        last4: "5454",
        expMonth: 3,
        providerRef: "pm_test_mc",
        makeDefault: true,
      },
      { authData: W.family2 },
    );
    expect(Object.keys(pm).sort()).toEqual([
      "addedAt",
      "autopay",
      "brand",
      "expMonth",
      "expYear",
      "id",
      "isDefault",
      "last4",
      "provider",
      "providerRef",
    ]);
    let { methods } = await commerce.savedPaymentMethods({ authData: W.family2 });
    expect(methods.filter((p) => p.isDefault).map((p) => p.id)).toEqual([pm.id]);
    ({ methods } = await commerce.setAutopay(
      { idempotencyKey: idem(), id: first.id, enabled: true },
      { authData: W.family2 },
    ));
    ({ methods } = await commerce.setAutopay(
      { idempotencyKey: idem(), id: pm.id, enabled: true },
      { authData: W.family2 },
    ));
    expect(methods.filter((p) => p.autopay).map((p) => p.id)).toEqual([pm.id]);
    ({ methods } = await commerce.removePaymentMethod(
      { idempotencyKey: idem(), id: pm.id },
      { authData: W.family2 },
    ));
    expect(methods.filter((p) => p.isDefault).map((p) => p.id)).toEqual([first.id]);
    expect(
      await codeOf(
        commerce.setDefaultPaymentMethod(
          { idempotencyKey: idem(), id: first.id },
          { authData: W.family },
        ),
      ),
    ).toBe("not_found");
  });

  it("validates discounts (unique, normalised codes) and toggles them in bulk", async () => {
    const base = {
      kind: "percent" as const,
      currency: null,
      appliesTo: ["camp"],
      validFrom: null,
      validUntil: null,
      maxRedemptions: 10,
      perPayerLimit: 1,
      minSubtotalMinor: 0,
      active: true,
    };
    const d = await commerce.upsertDiscount(
      { ...base, idempotencyKey: idem(), name: "Eid", code: "eid 20", value: 2_000 },
      { authData: W.owner },
    );
    expect(d.code).toBe("EID20");
    expect(
      await codeOf(
        commerce.upsertDiscount(
          { ...base, idempotencyKey: idem(), name: "Dup", code: "EID20", value: 500 },
          { authData: W.owner },
        ),
      ),
    ).toBe("already_exists");
    const r = await commerce.setDiscountsActive(
      { idempotencyKey: idem(), ids: [d.id, "dsc_nope"], active: false },
      { authData: W.owner },
    );
    expect(r.ok).toEqual([d.id]);
    expect(r.failed).toHaveLength(1);
  });

  it("settings need tax.manage (the front desk can't touch ZATCA or the refund threshold)", async () => {
    const inv = await commerce.invoicingSettings({ authData: W.owner });
    const ksa = inv.entities.find((e) => e.entity.country === "SA")!;
    expect(ksa.regime.rateBps).toBe(1500);
    expect(
      await codeOf(
        commerce.updateZatcaProfile(
          {
            idempotencyKey: idem(),
            entityId: ksa.entity.id,
            enabled: true,
            defaultKind: "simplified",
            address: {
              street: "King Fahd Rd",
              buildingNumber: "1234",
              district: "Al Olaya",
              city: "Riyadh",
              postalCode: "12345",
              country: "SA",
            },
            invoicePrefix: "RUH",
            onboarding: "not_started",
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    const patch = { refundApprovalThreshold: { amountMinor: 100_000, currency: "AED" } };
    expect(
      await codeOf(
        commerce.updateCommerceSettings(
          { idempotencyKey: idem(), patch },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    const was = (await commerce.commerceSettings({ authData: W.owner })).refundApprovalThreshold;
    const s = await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch },
      { authData: W.owner },
    );
    expect(s.refundApprovalThreshold.amountMinor).toBe(100_000);
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { refundApprovalThreshold: was } },
      { authData: W.owner },
    );
    // Spec 057 V.25: the autopay heads-up is the academy's (1–14 days, default 3).
    const dunning = (await commerce.commerceSettings({ authData: W.owner })).dunning;
    expect(dunning.autopayNoticeDays ?? 3).toBe(3);
    expect(
      await codeOf(
        commerce.updateCommerceSettings(
          { idempotencyKey: idem(), patch: { dunning: { ...dunning, autopayNoticeDays: 30 } } },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const five = await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { dunning: { ...dunning, autopayNoticeDays: 5 } } },
      { authData: W.owner },
    );
    expect(five.dunning.autopayNoticeDays).toBe(5);
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { dunning } },
      { authData: W.owner },
    );
    // Document numbering (Settings → General): 2–6 capitals / digits, each kind.
    const numbering = (await commerce.commerceSettings({ authData: W.owner })).numbering;
    expect(
      await codeOf(
        commerce.updateCommerceSettings(
          { idempotencyKey: idem(), patch: { numbering: { ...numbering, orderPrefix: "o-1" } } },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const renumbered = await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { numbering: { ...numbering, invoicePrefix: "ELT" } } },
      { authData: W.owner },
    );
    expect(renumbered.numbering.invoicePrefix).toBe("ELT");
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { numbering } },
      { authData: W.owner },
    );
  });
});
