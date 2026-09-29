import { describe, expect, it, vi } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

// Building the whole fixture world is slow on a busy machine; the first test pays the warm-up.
vi.setConfig({ testTimeout: 30_000 });

const NOW = new Date("2026-09-23T13:00:00Z");
const client = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const as = async (c: Awaited<ReturnType<typeof client>>, email: string) => {
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : String(e)),
  );
let k = 0;
const key = () => `k${++k}`;

describe("wallet & ledger", () => {
  it("derives the wallet from the ledger; the ledger always nets to zero", async () => {
    const c = await client("sara@elite.academy");
    const w = await c.wallet();
    expect(w.balance.currency).toBe("AED");
    expect(w.balance.amountMinor).toBe(
      w.grants.filter((g) => !g.expired).reduce((s, g) => s + g.remainingMinor, 0),
    );
    expect(w.history[0]!.balanceAfter.amountMinor).toBe(w.balance.amountMinor);
    await as(c, "reem@elite.academy");
    const ledger = await c.adminLedgerSummary();
    expect(ledger.net.amountMinor).toBe(0);
    expect(ledger.transactions).toBeGreaterThan(50);
  });

  it("expired credit is not usable and is posted as breakage", async () => {
    const c = await client("nadia@elite.academy");
    const w = await c.wallet();
    expect(w.grants.some((g) => g.expired)).toBe(true);
    expect(w.usable.amountMinor).toBe(w.balance.amountMinor);
    expect(w.history.some((h) => h.kind === "credit_expiry")).toBe(true);
  });

  it("manual adjustments need wallet.adjust, a reason, and never go below zero", async () => {
    const c = await client("hessa@elite.academy"); // front desk: no wallet.adjust
    const args = {
      idempotencyKey: key(),
      payerUserId: "usr_sara" as const,
      amountMinor: 1_000,
      source: "manual_adjustment" as const,
      reason: "Goodwill for the rain-out",
    };
    expect(await code(c.adjustWallet(args))).toBe("permission_denied");
    await as(c, "reem@elite.academy");
    expect(await code(c.adjustWallet({ ...args, idempotencyKey: key(), reason: "x" }))).toBe(
      "invalid_argument",
    );
    expect(
      await code(c.adjustWallet({ ...args, idempotencyKey: key(), amountMinor: -9_999_999 })),
    ).toBe("invalid_argument");
    const before = (await c.adminWallet("usr_sara")).balance.amountMinor;
    const k1 = key();
    await c.adjustWallet({ ...args, idempotencyKey: k1 });
    await c.adjustWallet({ ...args, idempotencyKey: k1 }); // replay: once
    expect((await c.adminWallet("usr_sara")).balance.amountMinor).toBe(before + 1_000);
    await c.adjustWallet({
      ...args,
      idempotencyKey: key(),
      amountMinor: -500,
      reason: "Correction of duplicate credit",
    });
    expect((await c.adminWallet("usr_sara")).balance.amountMinor).toBe(before + 500);
    expect((await c.adminLedgerSummary()).net.amountMinor).toBe(0);
  });
});

describe("orders & split payment", () => {
  it("family sees household orders with a status timeline; drafts stay hidden", async () => {
    const c = await client("sara@elite.academy");
    const rows = await c.myOrders();
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((r) => r.status !== "draft")).toBe(true);
    const o = await c.order(rows[0]!.id);
    expect(o.timeline.length).toBeGreaterThanOrEqual(4);
    const other = await client("omar@elite.academy");
    expect(await code(other.order(rows[0]!.id))).toBe("not_found");
  });

  it("pays with wallet credit + card; only the payer; replay-safe", async () => {
    const c = await client("khalid@elite.academy");
    const pending = (await c.myOrders()).find((o) => o.status === "pending_payment")!;
    const quote = await c.paymentQuote({ orderId: pending.id });
    expect(quote.maxFromWallet.amountMinor).toBeGreaterThan(0);
    const walletBefore = (await c.wallet()).balance.amountMinor;
    expect(
      await code(
        c.payWithSplit({
          idempotencyKey: key(),
          orderId: pending.id,
          walletMinor: quote.amountDue.amountMinor + 1,
          paymentMethodId: quote.defaultMethodId,
        }),
      ),
    ).toBe("invalid_argument");
    const k1 = key();
    const res = await c.payWithSplit({
      idempotencyKey: k1,
      orderId: pending.id,
      walletMinor: quote.maxFromWallet.amountMinor,
      paymentMethodId: quote.defaultMethodId,
    });
    await c.payWithSplit({
      idempotencyKey: k1,
      orderId: pending.id,
      walletMinor: quote.maxFromWallet.amountMinor,
      paymentMethodId: quote.defaultMethodId,
    });
    expect(res.fromWallet.amountMinor + res.byCard.amountMinor).toBe(quote.amountDue.amountMinor);
    expect(res.walletBalance.amountMinor).toBe(walletBefore - quote.maxFromWallet.amountMinor);
    expect((await c.order(pending.id)).status).toBe("paid");
    // Sara is a guardian of Layla but not this order's payer.
    await as(c, "sara@elite.academy");
    expect((await c.myOrders()).some((o) => o.id === pending.id)).toBe(true);
    await as(c, "reem@elite.academy");
    expect((await c.adminLedgerSummary()).net.amountMinor).toBe(0);
  });

  it("console creates an order with promo + VAT per line, then fulfils it", async () => {
    const c = await client("reem@elite.academy");
    const draft = {
      payerUserId: "usr_sara" as const,
      lines: [
        {
          productId: "prd_kit_home" as const,
          athleteId: "ath_adam" as const,
          variant: "YM",
          quantity: 1,
        },
        { productId: "prd_camp_winter" as const, athleteId: "ath_layla" as const, quantity: 1 },
      ],
      promoCode: "school10",
    };
    const q = await c.quoteOrder(draft);
    expect(q.promo?.applied).toBe(true);
    expect(q.tax.amountMinor).toBe(q.lines.reduce((s, l) => s + l.tax.amountMinor, 0));
    expect(q.total.amountMinor).toBe(
      q.subtotal.amountMinor - q.discount.amountMinor + q.tax.amountMinor,
    );
    expect(q.issuer?.regime.rateBps).toBe(500);
    const o = await c.createOrder({ ...draft, idempotencyKey: key(), submit: true });
    expect(o.status).toBe("pending_payment");
    expect(o.invoice?.amountDue.amountMinor).toBe(o.total.amountMinor);
    expect(
      await code(c.transitionOrders({ idempotencyKey: key(), orderIds: [o.id], to: "fulfilled" })),
    ).toBe("ok");
    const again = await c.order(o.id);
    expect(again.status).toBe("pending_payment"); // bulk reports the failure, nothing moved
    expect(
      await code(c.transitionOrders({ idempotencyKey: key(), orderIds: [o.id], to: "refunded" })),
    ).toBe("invalid_argument");
  });

  it("rejects bad drafts with field errors", async () => {
    const c = await client("reem@elite.academy");
    const q = await c.quoteOrder({
      payerUserId: "usr_sara",
      lines: [{ productId: "prd_kit_home", athleteId: "ath_yousef", quantity: 0 }],
    });
    expect(q.problems.map((p) => p.field)).toEqual(
      expect.arrayContaining(["lines.0.quantity", "lines.0.athleteId", "lines.0.variant"]),
    );
  });

  it("bills the Riyadh camp in SAR at 15% through the KSA entity", async () => {
    const c = await client("reem@elite.academy");
    const ksa = (await c.adminOrders()).find((o) => o.total.currency === "SAR")!;
    const o = await c.order(ksa.id);
    expect(o.issuer?.country).toBe("SA");
    expect(o.tax.amountMinor).toBe(12_000);
    const z = await c.zatcaPreview({ orderId: o.id });
    expect(z.data?.totals.total).toBe("920.00");
    expect(z.ready).toBe(false); // the KSA entity has no VAT number yet
    expect(z.missing.join(" ")).toMatch(/VAT number/);
  });
});

describe("refunds", () => {
  it("family requests always need approval; refunds never exceed what was paid", async () => {
    const c = await client("sara@elite.academy");
    const paid = (await c.myOrders()).find((o) => o.status === "fulfilled")!;
    const view = await c.order(paid.id);
    expect(
      await code(
        c.requestRefund({
          idempotencyKey: key(),
          orderId: paid.id,
          amountMinor: view.refundable.amountMinor + 1,
          destination: "wallet",
          reason: "other",
          note: "Too much",
        }),
      ),
    ).toBe("failed_precondition");
    const r = await c.requestRefund({
      idempotencyKey: key(),
      orderId: paid.id,
      amountMinor: 1_000,
      destination: "wallet",
      reason: "other",
      note: "Bag strap broke",
    });
    expect(r.status).toBe("pending_approval");
    expect(
      await code(
        c.requestRefund({
          idempotencyKey: key(),
          orderId: paid.id,
          amountMinor: 1_000,
          destination: "wallet",
          reason: "other",
          note: "Again",
        }),
      ),
    ).toBe("failed_precondition");
    const walletBefore = (await c.wallet()).balance.amountMinor;
    await as(c, "reem@elite.academy");
    const res = await c.decideRefunds({ idempotencyKey: key(), refundIds: [r.id], approve: true });
    expect(res.ok).toEqual([r.id]);
    await as(c, "sara@elite.academy");
    expect((await c.wallet()).balance.amountMinor).toBe(walletBefore + 1_000);
    const after = await c.order(paid.id);
    expect(after.status).toBe("partially_refunded");
    expect(after.refunds.find((x) => x.id === r.id)?.creditNote?.total.amountMinor).toBe(1_000);
  });

  it("over-threshold staff refunds need a second person (four eyes)", async () => {
    const c = await client("reem@elite.academy");
    const pending = await c.adminRefunds({ status: "pending_approval" });
    const byHessa = pending.find((r) => r.requestedByName.startsWith("Hessa"))!;
    expect(byHessa.overThreshold).toBe(true);
    expect(byHessa.can.decide).toBe(true);
    const order =
      (await c.adminOrders()).find(
        (o) => o.status === "fulfilled" && o.total.amountMinor > 50_000 && o.pendingRefunds === 0,
      ) ??
      (await c.adminOrders()).find(
        (o) =>
          ["paid", "fulfilled", "completed"].includes(o.status) &&
          o.total.amountMinor > 50_000 &&
          o.pendingRefunds === 0,
      )!;
    const mine = await c.issueRefund({
      idempotencyKey: key(),
      orderId: order.id,
      amountMinor: 50_001,
      destination: "card",
      reason: "goodwill",
      note: "Large goodwill",
    });
    expect(mine.status).toBe("pending_approval");
    expect(mine.can.decide).toBe(false);
    const res = await c.decideRefunds({
      idempotencyKey: key(),
      refundIds: [mine.id, byHessa.id],
      approve: true,
    });
    expect(res.ok).toEqual([byHessa.id]);
    expect(res.failed[0]?.message).toMatch(/Someone else/);
    expect((await c.adminLedgerSummary()).net.amountMinor).toBe(0);
  });

  it("front desk can't approve", async () => {
    const c = await client("hessa@elite.academy");
    const [r] = await c.adminRefunds({ status: "pending_approval" });
    expect(
      await code(c.decideRefunds({ idempotencyKey: key(), refundIds: [r!.id], approve: true })),
    ).toBe("permission_denied");
  });
});

describe("returns, disputes, cases", () => {
  it("kit returns follow request → approved → received → refunded", async () => {
    const c = await client("reem@elite.academy");
    const approved = (await c.adminReturns({ status: "approved" })).find(
      (r) => r.resolution === "refund",
    )!;
    expect(
      await code(
        c.advanceReturns({ idempotencyKey: key(), returnIds: [approved.id], to: "refunded" }),
      ),
    ).toBe("ok");
    expect((await c.adminReturns()).find((r) => r.id === approved.id)?.status).toBe("approved");
    await c.advanceReturns({ idempotencyKey: key(), returnIds: [approved.id], to: "received" });
    await c.advanceReturns({ idempotencyKey: key(), returnIds: [approved.id], to: "refunded" });
    const done = (await c.adminReturns()).find((r) => r.id === approved.id)!;
    expect(done.status).toBe("refunded");
    expect(done.refundId).toBeTruthy();
  });

  it("families can only return kit inside the window", async () => {
    const c = await client("sara@elite.academy");
    const kit = (await c.myOrders()).find((o) => o.kinds.includes("kit"))!;
    const o = await c.order(kit.id);
    const line = o.lines.find((l) => l.returnBlocker === null)!;
    const r = await c.requestReturn({
      idempotencyKey: key(),
      orderId: o.id,
      lineId: line.id,
      quantity: 1,
      reason: "wrong_size",
      resolution: "exchange",
      exchangeVariant: "YL",
      note: "",
    });
    expect(r.status).toBe("requested");
    const camp = (await c.myOrders()).find((x) => x.kinds.includes("camp"))!;
    const co = await c.order(camp.id);
    expect(
      await code(
        c.requestReturn({
          idempotencyKey: key(),
          orderId: co.id,
          lineId: co.lines[0]!.id,
          quantity: 1,
          reason: "other",
          resolution: "refund",
          note: "",
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("disputes need evidence before the deadline", async () => {
    const c = await client("reem@elite.academy");
    const d = (await c.adminDisputes()).find(
      (x) => x.status === "needs_response" && x.evidence.length === 0,
    )!;
    expect(d.submitBlocker).toMatch(/evidence/);
    expect(await code(c.submitDisputeEvidence({ idempotencyKey: key(), disputeId: d.id }))).toBe(
      "failed_precondition",
    );
    await c.addDisputeEvidence({
      idempotencyKey: key(),
      disputeId: d.id,
      kind: "attendance_record",
      name: "register.csv",
    });
    expect((await c.submitDisputeEvidence({ idempotencyKey: key(), disputeId: d.id })).status).toBe(
      "under_review",
    );
  });

  it("cases: family opens, staff resolves with credit; internal notes stay internal", async () => {
    const c = await client("sara@elite.academy");
    const opened = await c.openCase({
      idempotencyKey: key(),
      category: "billing",
      subject: "Double charge",
      description: "I was charged twice for September.",
    });
    expect(opened.priority).toBe("high");
    await as(c, "reem@elite.academy");
    expect(
      await code(c.updateCase({ idempotencyKey: key(), caseId: opened.id, status: "resolved" })),
    ).toBe("failed_precondition");
    await c.updateCase({
      idempotencyKey: key(),
      caseId: opened.id,
      note: { body: "Checked Stripe — one charge only.", internal: true },
    });
    const before = (await c.adminWallet("usr_sara")).balance.amountMinor;
    await c.updateCase({
      idempotencyKey: key(),
      caseId: opened.id,
      status: "resolved",
      outcome: {
        kind: "credit",
        amount: { amountMinor: 2_000, currency: "AED" },
        summary: "Goodwill credit for the confusion",
      },
    });
    expect((await c.adminWallet("usr_sara")).balance.amountMinor).toBe(before + 2_000);
    await as(c, "sara@elite.academy");
    const mine = await c.resolutionCase(opened.id);
    expect(mine.status).toBe("resolved");
    expect(mine.notes.some((n) => n.internal)).toBe(false);
  });
});

describe("saved cards", () => {
  it("stores only brand/last4/expiry + provider ref; one default; one autopay", async () => {
    const c = await client("sara@elite.academy");
    expect(
      await code(
        c.addPaymentMethod({
          idempotencyKey: key(),
          brand: "visa",
          last4: "12",
          expMonth: 1,
          expYear: 2030,
          providerRef: "pm_test",
        }),
      ),
    ).toBe("invalid_argument");
    const pm = await c.addPaymentMethod({
      idempotencyKey: key(),
      brand: "mastercard",
      last4: "5454",
      expMonth: 3,
      expYear: 2031,
      providerRef: "pm_test_mc",
      makeDefault: true,
    });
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
    let list = await c.savedPaymentMethods();
    expect(list.filter((p) => p.isDefault).map((p) => p.id)).toEqual([pm.id]);
    list = await c.setAutopay({ idempotencyKey: key(), paymentMethodId: pm.id, enabled: true });
    expect(list.filter((p) => p.autopay).map((p) => p.id)).toEqual([pm.id]);
    list = await c.removePaymentMethod({ idempotencyKey: key(), paymentMethodId: pm.id });
    expect(list.filter((p) => p.isDefault)).toHaveLength(1);
  });
});

describe("discounts, plans, settings", () => {
  it("validates discounts and toggles them in bulk", async () => {
    const c = await client("reem@elite.academy");
    expect(
      await code(
        c.upsertDiscount({
          idempotencyKey: key(),
          name: "Dup",
          code: "SCHOOL10",
          kind: "percent",
          value: 500,
          currency: null,
          appliesTo: ["kit"],
          validFrom: null,
          validUntil: null,
          maxRedemptions: null,
          perPayerLimit: null,
          minSubtotalMinor: 0,
          active: true,
        }),
      ),
    ).toBe("invalid_argument");
    const d = await c.upsertDiscount({
      idempotencyKey: key(),
      name: "Eid",
      code: "eid 20",
      kind: "percent",
      value: 2000,
      currency: null,
      appliesTo: ["camp"],
      validFrom: null,
      validUntil: null,
      maxRedemptions: 10,
      perPayerLimit: 1,
      minSubtotalMinor: 0,
      active: true,
    });
    expect(d.code).toBe("EID20");
    const r = await c.setDiscountsActive({
      idempotencyKey: key(),
      ids: [d.id, "dsc_nope"],
      active: false,
    });
    expect(r.ok).toEqual([d.id]);
    expect(r.failed).toHaveLength(1);
  });

  it("creates an instalment plan that sums to the amount due", async () => {
    const c = await client("reem@elite.academy");
    const planned = new Set((await c.adminPaymentPlans()).map((p) => p.invoiceId));
    const open =
      (await c.adminInvoices()).find(
        (i) => i.status === "issued" && !planned.has(i.id) && i.total.currency !== "SAR",
      ) ?? (await c.adminInvoices()).find((i) => i.status === "issued" && !planned.has(i.id))!;
    const p = await c.createPaymentPlan({
      idempotencyKey: key(),
      invoiceId: open.id,
      count: 3,
      firstDueOn: "2026-10-01",
      interval: "monthly",
      autopay: false,
    });
    expect(p.instalments.reduce((s, i) => s + i.amount.amountMinor, 0)).toBe(
      open.amountDue.amountMinor,
    );
    expect(
      await code(
        c.createPaymentPlan({
          idempotencyKey: key(),
          invoiceId: open.id,
          count: 3,
          firstDueOn: "2026-10-01",
          interval: "monthly",
          autopay: false,
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("dunning lists overdue invoices with a stage", async () => {
    const c = await client("reem@elite.academy");
    const rows = await c.adminDunning();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]!.state.daysOverdue).toBeGreaterThanOrEqual(rows.at(-1)!.state.daysOverdue);
  });

  it("settings: tax.manage for ZATCA; the invoice counter only goes up", async () => {
    const c = await client("reem@elite.academy");
    const inv = await c.invoicingSettings();
    const ksa = inv.entities.find((e) => e.entity.country === "SA")!;
    expect(ksa.regime.rateBps).toBe(1500);
    expect(inv.scopes.find((s) => s.scopeId === "scp_riyadh")?.inheritedFrom).toBe(
      "scp_org_aquatics",
    );
    const profile = { ...ksa.zatca!, nextIcv: 0 };
    expect(await code(c.updateZatcaProfile({ idempotencyKey: key(), profile }))).toBe(
      "invalid_argument",
    );
    await as(c, "hessa@elite.academy");
    expect(
      await code(
        c.updateZatcaProfile({ idempotencyKey: key(), profile: { ...profile, nextIcv: 5 } }),
      ),
    ).toBe("permission_denied");
    await as(c, "reem@elite.academy");
    const s = await c.updateCommerceSettings({
      idempotencyKey: key(),
      patch: { refundApprovalThreshold: { amountMinor: 100_000, currency: "AED" } },
    });
    expect(s.refundApprovalThreshold.amountMinor).toBe(100_000);
  });
});

describe("Finance › Invoices (pilot: issue, void, remind, transfer / cash)", () => {
  it("issues, part-pays by transfer, pays in cash, and keeps the ledger at zero", async () => {
    const c = await client("reem@elite.academy");
    const athlete = (await c.adminInvoices())[0]!.athleteId;
    const inv = await c.issueInvoice({
      idempotencyKey: key(),
      athleteId: athlete,
      description: "Private sessions × 5",
      amountMinor: 10_000,
      dueOn: "2026-10-01",
    });
    expect(inv).toMatchObject({ status: "issued", athleteId: athlete });
    expect(inv.total.amountMinor).toBeGreaterThanOrEqual(10_000);
    const part = await c.recordInvoicePayment({
      idempotencyKey: key(),
      invoiceId: inv.id,
      method: "transfer",
      amountMinor: 1_000,
      reference: "TRX-1",
    });
    expect(part.status).toBe("partially_paid");
    const paid = await c.recordInvoicePayment({
      idempotencyKey: key(),
      invoiceId: inv.id,
      method: "cash",
      amountMinor: part.amountDue.amountMinor,
      reference: "R-1",
    });
    expect(paid).toMatchObject({ status: "paid", amountDue: { amountMinor: 0 } });
    expect((await c.adminLedgerSummary()).net.amountMinor).toBe(0);
    const v = await c.voidInvoices({ idempotencyKey: key(), invoiceIds: [inv.id], reason: "x" });
    expect(v.failed[0]?.message).toMatch(/refund/);
  });

  it("voids an unpaid invoice and reminds open ones; families can't", async () => {
    const c = await client("reem@elite.academy");
    const open = (await c.adminInvoices()).find(
      (i) =>
        i.status === "issued" &&
        i.membershipId !== null &&
        i.amountDue.amountMinor === i.total.amountMinor,
    )!;
    const r = await c.remindInvoices({ idempotencyKey: key(), invoiceIds: [open.id] });
    expect(r.ok).toEqual([open.id]);
    const v = await c.voidInvoices({ idempotencyKey: key(), invoiceIds: [open.id], reason: "Dup" });
    expect(v.ok).toEqual([open.id]);
    expect((await c.adminInvoices({ status: "void" })).some((i) => i.id === open.id)).toBe(true);
    expect((await c.adminLedgerSummary()).net.amountMinor).toBe(0);
    await as(c, "khalid@elite.academy");
    expect(
      await code(c.voidInvoices({ idempotencyKey: key(), invoiceIds: [open.id], reason: "x" })),
    ).toBe("permission_denied");
    const setup = await c.createCardSetup({ idempotencyKey: key() });
    expect(setup.clientSecret).toMatch(/_secret_fake$/);
  });
});
