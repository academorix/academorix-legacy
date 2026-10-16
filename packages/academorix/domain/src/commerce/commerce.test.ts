import { describe, expect, it } from "vitest";

import type { BusinessEntity } from "../entities";
import {
  accountBalance,
  allocateCredit,
  allocateDiscount,
  assertBalanced,
  bpsOf,
  buildZatcaInvoice,
  buildZatcaQr,
  canTransitionOrder,
  caseSla,
  caseTransitionBlocker,
  cardPaymentEntries,
  checkRefundAmount,
  checkWalletAdjustment,
  computeTax,
  creditExpiryEntries,
  creditGrantEntries,
  creditNoteSplit,
  discountAmount,
  discountBlocker,
  disputeDeadline,
  disputeSubmitBlocker,
  dunningSchedule,
  dunningState,
  freezeBlocker,
  fromBase64,
  grantsRemaining,
  grantsToExpire,
  invoiceIssuedEntries,
  isCardExpired,
  isKsaVatNumber,
  LedgerError,
  mulDivRound,
  orderTimeline,
  parseZatcaQr,
  postTransaction,
  prorate,
  refundDecisionBlocker,
  refundAwaitsResolution,
  refundEntries,
  refundNeedsApproval,
  refundableMinor,
  resolveInvoiceIssuer,
  returnBlocker,
  scheduleInstalments,
  refreshPlan,
  siblingDiscountBps,
  splitEvenly,
  splitGross,
  statusAfterRefund,
  statusAfterRefundFailed,
  toBase64,
  transitionOrder,
  trialBalance,
  usableCredit,
  validateCardSetup,
  walletBalance,
  walletPaymentEntries,
  withDefault,
  zatcaAmount,
  zatcaReadiness,
  ZATCA_FIRST_PIH,
  type CreditGrant,
  type Discount,
  type LedgerEntry,
  type LedgerTransaction,
  type Order,
} from "./index";

let seq = 0;
const txn = (entries: LedgerEntry[], extra: Partial<LedgerTransaction> = {}): LedgerTransaction =>
  postTransaction({
    id: `ltx_${++seq}`,
    at: `2026-09-${String(10 + (seq % 15)).padStart(2, "0")}T10:00:00Z`,
    kind: "card_payment",
    memo: "",
    ref: null,
    actorUserId: null,
    entries,
    ...extra,
  });

describe("amounts", () => {
  it("rounds half-up symmetrically in integers", () => {
    expect(bpsOf(1_000, 500)).toBe(50);
    expect(bpsOf(333, 500)).toBe(17); // 16.65 → 17
    expect(bpsOf(330, 500)).toBe(17); // 16.5 → 17
    expect(bpsOf(-330, 500)).toBe(-17);
    expect(mulDivRound(100, 1, 3)).toBe(33);
    expect(() => bpsOf(10.5, 500)).toThrow();
  });

  it("splits evenly with the remainder first, summing exactly", () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(100_001, 4).reduce((a, b) => a + b, 0)).toBe(100_001);
  });
});

describe("ledger", () => {
  it("rejects unbalanced, mixed-currency or fractional transactions", () => {
    expect(() => assertBalanced([{ account: "cash", amountMinor: 100, currency: "AED" }])).toThrow(
      LedgerError,
    );
    expect(() =>
      assertBalanced([
        { account: "cash", amountMinor: 100, currency: "AED" },
        { account: "revenue", amountMinor: -99, currency: "AED" },
      ]),
    ).toThrow(/Unbalanced/);
    expect(() =>
      assertBalanced([
        { account: "cash", amountMinor: 100, currency: "AED" },
        { account: "revenue", amountMinor: -100, currency: "SAR" },
      ]),
    ).toThrow(/one currency/);
    expect(() =>
      assertBalanced([
        { account: "cash", amountMinor: 1.5, currency: "AED" },
        { account: "revenue", amountMinor: -1.5, currency: "AED" },
      ]),
    ).toThrow(/integer/);
  });

  it("derives balances; the trial balance always sums to zero", () => {
    const u = "usr_sara";
    const txns = [
      txn(invoiceIssuedEntries(u, 45_000, 2_250, "AED")),
      txn(creditGrantEntries(u, 10_000, "AED", "promotions")),
      txn(walletPaymentEntries(u, 10_000, "AED")),
      txn(cardPaymentEntries(u, 37_250, "AED")),
      txn(refundEntries(u, 9_524, 476, "AED", "wallet")),
    ];
    expect(accountBalance(txns, `receivable:${u}`)).toBe(0);
    expect(walletBalance(txns, u)).toBe(10_000);
    const tb = trialBalance(txns);
    expect([...tb.values()].reduce((a, b) => a + b, 0)).toBe(0);
    expect(tb.get("vat")).toBe(-2_250 + 476);
  });

  it("stays balanced for any random sequence of postings", () => {
    let r = 7;
    const rnd = (n: number) => (r = (r * 48271) % 2147483647) % n;
    const txns: LedgerTransaction[] = [];
    for (let i = 0; i < 300; i++) {
      const u = `usr_${rnd(4)}`;
      const amt = 1 + rnd(90_000);
      const tax = bpsOf(amt, 500);
      const pick = rnd(5);
      txns.push(
        txn(
          pick === 0
            ? invoiceIssuedEntries(u, amt, tax, "AED")
            : pick === 1
              ? cardPaymentEntries(u, amt, "AED")
              : pick === 2
                ? creditGrantEntries(u, amt, "AED", "adjustments")
                : pick === 3
                  ? refundEntries(u, amt, tax, "AED", rnd(2) ? "card" : "wallet")
                  : creditExpiryEntries(u, amt, "AED"),
        ),
      );
    }
    const sum = [...trialBalance(txns).values()].reduce((a, b) => a + b, 0);
    expect(sum).toBe(0);
  });
});

describe("wallet credit grants", () => {
  const u = "usr_sara";
  const grant = (
    id: string,
    amountMinor: number,
    expiresOn: string | null,
    grantedAt = "2026-09-01T00:00:00Z",
  ): CreditGrant => ({
    id: `wcg_${id}`,
    payerUserId: u,
    source: "make_up",
    amountMinor,
    currency: "AED",
    grantedAt,
    expiresOn,
    reason: "Make-up",
    grantedBy: null,
  });

  it("spends the soonest-expiring credit first and skips expired lots", () => {
    const gs = [
      grant("a", 5_000, null),
      grant("b", 3_000, "2026-10-01"),
      grant("c", 2_000, "2026-09-01"),
    ];
    const rem = grantsRemaining(gs, [], "2026-09-15");
    expect(usableCredit(rem)).toBe(8_000); // c expired
    expect(allocateCredit(rem, 4_000)).toEqual([
      { grantId: "wcg_b", amountMinor: 3_000 },
      { grantId: "wcg_a", amountMinor: 1_000 },
    ]);
    expect(() => allocateCredit(rem, 9_000)).toThrow(/Not enough/);
    expect(grantsToExpire(rem).map((g) => g.id)).toEqual(["wcg_c"]);
  });

  it("tracks remaining per grant from allocations, matching the ledger balance", () => {
    const gs = [grant("a", 5_000, null), grant("b", 3_000, "2026-10-01")];
    const grantsTx = gs.map((g) => txn(creditGrantEntries(u, g.amountMinor, "AED", "promotions")));
    const spend = txn(walletPaymentEntries(u, 4_000, "AED"), {
      allocations: allocateCredit(grantsRemaining(gs, [], "2026-09-15"), 4_000),
    });
    const all = [...grantsTx, spend];
    const rem = grantsRemaining(gs, all, "2026-09-15");
    expect(rem.map((g) => g.remainingMinor)).toEqual([4_000, 0]);
    expect(walletBalance(all, u)).toBe(usableCredit(rem));
  });

  it("validates manual adjustments", () => {
    const base = {
      reason: "Goodwill for the cancelled camp",
      balanceMinor: 1_000,
      today: "2026-09-15",
    };
    expect(checkWalletAdjustment({ ...base, amountMinor: 500 })).toBeNull();
    expect(checkWalletAdjustment({ ...base, amountMinor: 0 })).toMatch(/non-zero/);
    expect(checkWalletAdjustment({ ...base, amountMinor: 500, expiresOn: "2026-02-30" })).toMatch(
      /must be a date/,
    );
    expect(checkWalletAdjustment({ ...base, amountMinor: 500, reason: "x" })).toMatch(/reason/);
    expect(checkWalletAdjustment({ ...base, amountMinor: -1_500 })).toMatch(/below zero/);
    expect(checkWalletAdjustment({ ...base, amountMinor: 500, expiresOn: "2026-01-01" })).toMatch(
      /past/,
    );
  });
});

const order = (over: Partial<Order> = {}): Order => ({
  id: "ord_1",
  number: "ORD-1",
  payerUserId: "usr_sara",
  scopeId: "scp_org_sport",
  status: "draft",
  lines: [],
  currency: "AED",
  subtotal: { amountMinor: 10_000, currency: "AED" },
  discount: { amountMinor: 0, currency: "AED" },
  tax: { amountMinor: 500, currency: "AED" },
  total: { amountMinor: 10_500, currency: "AED" },
  paidFromWallet: { amountMinor: 0, currency: "AED" },
  paidByCard: { amountMinor: 0, currency: "AED" },
  refunded: { amountMinor: 0, currency: "AED" },
  discountIds: [],
  promoCode: null,
  invoiceId: null,
  createdAt: "2026-09-01T10:00:00Z",
  createdByUserId: "usr_sara",
  paidOn: null,
  fulfilledOn: null,
  history: [{ status: "draft", at: "2026-09-01T10:00:00Z", byUserId: "usr_sara", note: null }],
  ...over,
});

describe("order machine", () => {
  it("walks the happy path and records history", () => {
    let o = order();
    for (const s of ["pending_payment", "paid", "fulfilled", "completed"] as const)
      o = transitionOrder(o, s, { at: "2026-09-02T10:00:00Z", byUserId: null });
    expect(o.status).toBe("completed");
    expect(o.paidOn).toBe("2026-09-02");
    expect(o.history).toHaveLength(5);
    expect(orderTimeline(o).map((s) => s.state)).toEqual(["done", "done", "done", "current"]);
  });

  it("refuses illegal jumps", () => {
    expect(canTransitionOrder("draft", "paid")).toBe(false);
    expect(canTransitionOrder("paid", "cancelled")).toBe(false);
    expect(canTransitionOrder("refunded", "completed")).toBe(false);
    expect(() => transitionOrder(order(), "fulfilled", { at: "x", byUserId: null })).toThrow(
      /can't go/,
    );
  });

  it("lands in partially_refunded or refunded by amount", () => {
    const paid = order({ status: "paid", paidByCard: { amountMinor: 10_500, currency: "AED" } });
    expect(statusAfterRefund(paid, 500)).toBe("partially_refunded");
    expect(statusAfterRefund(paid, 10_500)).toBe("refunded");
  });

  it("goes back to its pre-refund status when a refund fails (S.77)", () => {
    const h = (status: string) => ({ status, at: "x", byUserId: null, note: null }) as never;
    const o = order({
      status: "refunded",
      paidByCard: { amountMinor: 10_500, currency: "AED" },
      history: [
        h("pending_payment"),
        h("paid"),
        h("fulfilled"),
        h("partially_refunded"),
        h("refunded"),
      ],
    });
    expect(statusAfterRefundFailed(o, 0)).toBe("fulfilled");
    expect(statusAfterRefundFailed(o, 500)).toBe("partially_refunded");
    expect(refundAwaitsResolution({ status: "failed", resolution: null })).toBe(true);
    expect(refundAwaitsResolution({ status: "failed", resolution: "closed" })).toBe(false);
    expect(
      refundDecisionBlocker(
        { status: "failed", requestedBy: "staff", requestedByUserId: "usr_a" as never },
        "usr_a",
      ),
    ).toBeNull();
  });

  it("shows off-path statuses on the timeline", () => {
    const t = orderTimeline(
      order({
        status: "cancelled",
        history: [{ status: "cancelled", at: "a", byUserId: null, note: null }],
      }),
    );
    expect(t.at(-1)).toMatchObject({ status: "cancelled", state: "current" });
  });
});

describe("refunds", () => {
  it("never exceeds what was paid, counting pending refunds", () => {
    const refunds = [
      { status: "processed" as const, amount: { amountMinor: 4_000, currency: "AED" } },
      { status: "pending_approval" as const, amount: { amountMinor: 3_000, currency: "AED" } },
      { status: "rejected" as const, amount: { amountMinor: 9_000, currency: "AED" } },
      { status: "failed" as const, amount: { amountMinor: 2_000, currency: "AED" } },
    ];
    const left = refundableMinor(10_000, refunds);
    expect(left).toBe(3_000);
    expect(checkRefundAmount(3_000, left)).toBeNull();
    expect(checkRefundAmount(3_001, left)).toMatch(/exceed/);
    expect(checkRefundAmount(0, left)).toMatch(/positive/);
    expect(checkRefundAmount(1, 0)).toMatch(/Nothing/);
  });

  it("requires approval over the threshold or for family requests, by someone else", () => {
    expect(refundNeedsApproval(50_000, "staff")).toBe(false);
    expect(refundNeedsApproval(50_001, "staff")).toBe(true);
    expect(refundNeedsApproval(100, "family")).toBe(true);
    const r = {
      status: "pending_approval" as const,
      requestedByUserId: "usr_a" as const,
      requestedBy: "staff" as const,
    };
    expect(refundDecisionBlocker(r, "usr_a")).toMatch(/Someone else/);
    expect(refundDecisionBlocker(r, "usr_b")).toBeNull();
    expect(refundDecisionBlocker({ ...r, status: "processed" }, "usr_b")).toMatch(/already/);
  });
});

describe("returns", () => {
  const base = {
    kind: "kit",
    returnWindowDays: 14,
    fulfilledOn: "2026-09-01",
    today: "2026-09-10",
    quantity: 1,
    lineQuantity: 2,
    alreadyReturning: 0,
  };
  it("allows kit inside its window only", () => {
    expect(returnBlocker(base)).toBeNull();
    expect(returnBlocker({ ...base, kind: "camp" })).toMatch(/Only kit/);
    expect(returnBlocker({ ...base, today: "2026-09-16" })).toMatch(/window has closed/);
    expect(returnBlocker({ ...base, fulfilledOn: null })).toMatch(/handed over/);
    expect(returnBlocker({ ...base, quantity: 2, alreadyReturning: 1 })).toMatch(/more than/);
  });
});

describe("disputes and cases", () => {
  const now = new Date("2026-09-15T12:00:00Z");
  it("flags evidence deadlines", () => {
    expect(
      disputeDeadline({ status: "needs_response", evidenceDueBy: "2026-09-16T12:00:00Z" }, now)
        .urgency,
    ).toBe("urgent");
    expect(
      disputeDeadline({ status: "needs_response", evidenceDueBy: "2026-09-25T12:00:00Z" }, now)
        .urgency,
    ).toBe("ok");
    expect(
      disputeDeadline({ status: "needs_response", evidenceDueBy: "2026-09-14T12:00:00Z" }, now)
        .overdue,
    ).toBe(true);
    expect(
      disputeSubmitBlocker(
        { status: "needs_response", evidence: [], evidenceDueBy: "2026-09-20T00:00:00Z" },
        now,
      ),
    ).toMatch(/evidence/);
  });

  it("maps evidence onto Stripe's fields and explains what blocks a submission", async () => {
    const { disputeEvidencePlan, evidenceInputBlocker, disputeStatusFromStripe } = await import(
      "./disputes"
    );
    const base = { addedAt: "2026-09-15T10:00:00Z", addedByUserId: "usr_a" };
    const file = (id: string, kind: "receipt" | "other" | "attendance_record", extra = {}) => ({
      ...base,
      id,
      kind,
      name: `${id}.pdf`,
      fileId: `fil_${id}`,
      mime: "application/pdf",
      sizeBytes: 1_000,
      ...extra,
    });
    const plan = disputeEvidencePlan([
      file("a", "receipt"),
      file("b", "receipt"),
      { ...base, id: "c", kind: "attendance_record", name: "Attendance", text: "Attended 4/4" },
      { ...base, id: "d", kind: "other", name: "Note", text: "First" },
      { ...base, id: "e", kind: "receipt", name: "Note 2", text: "Second" },
    ]);
    expect(plan).toEqual({
      ok: true,
      text: { access_activity_log: "Attended 4/4", uncategorized_text: "First\n\nSecond" },
      files: [
        { field: "receipt", evidenceId: "a", fileId: "fil_a" },
        { field: "uncategorized_file", evidenceId: "b", fileId: "fil_b" },
      ],
    });
    // A third receipt has nowhere to go.
    const full = disputeEvidencePlan([file("a", "receipt"), file("b", "receipt"), file("c", "receipt")]);
    expect(full.ok ? null : full.blocker).toMatch(/one file per kind/);
    // Over 4.5 MB together.
    const big = disputeEvidencePlan([file("a", "receipt", { sizeBytes: 4_000_000 }), file("b", "attendance_record", { sizeBytes: 1_000_000 })]);
    expect(big.ok ? null : big.blocker).toMatch(/4\.5 MB/);
    // A type the network refuses.
    const gif = disputeEvidencePlan([file("a", "receipt", { mime: "image/gif" })]);
    expect(gif.ok ? null : gif.blocker).toMatch(/PDF, JPEG or PNG/);
    // A label with no content (recorded before uploads existed) can't be sent.
    const legacy = disputeEvidencePlan([{ ...base, kind: "receipt", name: "receipt.pdf" }]);
    expect(legacy.ok ? null : legacy.blocker).toMatch(/file or written statement/);
    expect(
      disputeSubmitBlocker(
        {
          status: "needs_response",
          evidence: [{ ...base, kind: "receipt", name: "receipt.pdf" }],
          evidenceDueBy: "2026-09-20T00:00:00Z",
        },
        now,
      ),
    ).toMatch(/file or written statement/);

    expect(evidenceInputBlocker({ name: "Receipt", fileId: "fil_a" })).toBeNull();
    expect(evidenceInputBlocker({ name: "Receipt", text: "We delivered" })).toBeNull();
    expect(evidenceInputBlocker({ name: "Receipt" })).toMatch(/either/);
    expect(evidenceInputBlocker({ name: "Receipt", fileId: "fil_a", text: "x" })).toMatch(/either/);
    expect(evidenceInputBlocker({ name: "R", fileId: "fil_a" })).toMatch(/Name/);
    expect(evidenceInputBlocker({ name: "Long", text: "x".repeat(20_001) })).toMatch(/at most/);

    expect(disputeStatusFromStripe("warning_needs_response")).toBe("needs_response");
    expect(disputeStatusFromStripe("under_review")).toBe("under_review");
    expect(disputeStatusFromStripe("warning_closed")).toBe("won");
    expect(disputeStatusFromStripe("lost")).toBe("lost");
    expect(disputeStatusFromStripe("charge_refunded")).toBeNull();
  });

  it("dispute withdrawals and reinstatements balance and move the Stripe balance", async () => {
    const { disputeFundsEntries } = await import("./ledger");
    const withdrawn = disputeFundsEntries(-10_000, 1_500, "AED");
    const back = disputeFundsEntries(10_000, 0, "AED");
    assertBalanced(withdrawn.filter((e) => e.amountMinor !== 0));
    assertBalanced(back.filter((e) => e.amountMinor !== 0));
    expect(withdrawn).toContainEqual({ account: "cash", amountMinor: -11_500, currency: "AED" });
    expect(withdrawn).toContainEqual({ account: "dispute_losses", amountMinor: 10_000, currency: "AED" });
    expect(withdrawn).toContainEqual({ account: "processing_fees", amountMinor: 1_500, currency: "AED" });
    const losses = [...withdrawn, ...back]
      .filter((e) => e.account === "dispute_losses")
      .reduce((s, e) => s + e.amountMinor, 0);
    expect(losses).toBe(0);
  });

  it("tracks SLA and needs an outcome to resolve", () => {
    const c = { status: "open" as const, slaDueAt: "2026-09-15T20:00:00Z", resolvedAt: null };
    expect(caseSla(c, now).state).toBe("at_risk");
    expect(caseSla({ ...c, slaDueAt: "2026-09-15T10:00:00Z" }, now).breached).toBe(true);
    expect(caseTransitionBlocker(c, "resolved", null)).toMatch(/outcome/);
    expect(
      caseTransitionBlocker(c, "resolved", {
        kind: "credit",
        amount: null,
        summary: "Credit for missed session",
      }),
    ).toMatch(/amount/);
    expect(
      caseTransitionBlocker(c, "resolved", {
        kind: "no_action",
        amount: null,
        summary: "Explained the policy",
      }),
    ).toBeNull();
    expect(caseTransitionBlocker(c, "closed", null)).toMatch(/can't go/);
  });
});

describe("payment methods", () => {
  it("handles expiry and exactly one default", () => {
    expect(isCardExpired({ expMonth: 9, expYear: 2026 }, "2026-09-30")).toBe(false);
    expect(isCardExpired({ expMonth: 8, expYear: 2026 }, "2026-09-01")).toBe(true);
    expect(isCardExpired({ expMonth: null, expYear: null }, "2026-09-01")).toBe(false);
    const ms = withDefault(
      [
        {
          id: "a",
          brand: "visa" as const,
          last4: "4242",
          expMonth: 1,
          expYear: 2030,
          isDefault: true,
        },
        {
          id: "b",
          brand: "mastercard" as const,
          last4: "4444",
          expMonth: 1,
          expYear: 2030,
          isDefault: false,
        },
      ],
      "b",
    );
    expect(ms.filter((m) => m.isDefault).map((m) => m.id)).toEqual(["b"]);
    expect(
      validateCardSetup(
        { brand: "visa", last4: "42", expMonth: 1, expYear: 2030, providerRef: "pm_x" },
        "2026-09-01",
      ),
    ).toMatch(/last 4/);
    expect(
      validateCardSetup(
        { brand: "apple_pay", last4: null, expMonth: null, expYear: null, providerRef: "pm_ap" },
        "2026-09-01",
      ),
    ).toBeNull();
  });
});

describe("pricing", () => {
  const promo: Discount = {
    id: "dsc_1",
    name: "Back to school",
    code: "SCHOOL10",
    kind: "percent",
    value: 1000,
    currency: null,
    appliesTo: ["kit", "camp"],
    validFrom: "2026-09-01",
    validUntil: "2026-09-30",
    maxRedemptions: 100,
    redemptions: 99,
    perPayerLimit: 1,
    minSubtotalMinor: 5_000,
    active: true,
    createdAt: "2026-08-01T00:00:00Z",
  };
  const ctx = {
    today: "2026-09-15",
    kinds: ["kit" as const],
    subtotalMinor: 10_000,
    currency: "AED",
    payerRedemptions: 0,
  };

  it("checks promo code eligibility", () => {
    expect(discountBlocker(promo, ctx)).toBeNull();
    expect(discountBlocker({ ...promo, redemptions: 100 }, ctx)).toMatch(/fully/);
    expect(discountBlocker(promo, { ...ctx, today: "2026-10-01" })).toMatch(/expired/);
    expect(discountBlocker(promo, { ...ctx, kinds: ["membership"] })).toMatch(/doesn't apply/);
    expect(discountBlocker(promo, { ...ctx, payerRedemptions: 1 })).toMatch(/already/);
    expect(discountBlocker(promo, { ...ctx, subtotalMinor: 100 })).toMatch(/minimum/);
  });

  it("computes and allocates discounts exactly", () => {
    expect(discountAmount(promo, 10_005)).toBe(1_001); // 1000.5 → half-up
    expect(discountAmount({ kind: "fixed", value: 99_999 }, 10_000)).toBe(10_000);
    const parts = allocateDiscount([3_333, 3_333, 3_334], 1_000);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1_000);
    expect(siblingDiscountBps(0)).toBe(0);
    expect(siblingDiscountBps(1)).toBe(1000);
    expect(siblingDiscountBps(4)).toBe(1500);
  });

  it("pro-rates by days remaining, inclusive", () => {
    expect(prorate(30_000, "2026-09-01", "2026-09-30", "2026-09-01")).toBe(30_000);
    expect(prorate(30_000, "2026-09-01", "2026-09-30", "2026-09-16")).toBe(15_000);
    expect(prorate(30_000, "2026-09-01", "2026-09-30", "2026-10-05")).toBe(0);
  });

  it("enforces the freeze policy", () => {
    const base = {
      status: "active",
      from: "2026-09-20",
      until: "2026-10-03",
      today: "2026-09-15",
      daysUsedThisYear: 0,
    };
    expect(freezeBlocker(base)).toBeNull();
    expect(freezeBlocker({ ...base, status: "past_due" })).toMatch(/active/);
    expect(freezeBlocker({ ...base, from: "2026-09-16" })).toMatch(/notice/);
    expect(freezeBlocker({ ...base, until: "2026-09-22" })).toMatch(/at least/);
    expect(freezeBlocker({ ...base, daysUsedThisYear: 80 })).toMatch(/left this year/);
  });

  it("schedules instalments that sum exactly and derives plan status", () => {
    const inst = scheduleInstalments({ amountMinor: 180_001, currency: "AED" }, 3, "2026-01-31");
    expect(inst.map((i) => i.amount.amountMinor)).toEqual([60_001, 60_000, 60_000]);
    expect(inst.map((i) => i.dueOn)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    const plan = {
      id: "ipl_1" as const,
      payerUserId: "usr_sara" as const,
      invoiceId: null,
      orderId: null,
      description: "",
      total: { amountMinor: 180_001, currency: "AED" },
      instalments: inst,
      autopay: true,
      paymentMethodId: null,
      status: "active" as const,
      createdAt: "",
    };
    expect(refreshPlan(plan, "2026-04-01").status).toBe("defaulted");
    expect(refreshPlan(plan, "2026-02-01").instalments[0]!.status).toBe("overdue");
  });

  it("builds a dunning schedule and stage", () => {
    const s = dunningSchedule("2026-09-10");
    expect(s[0]).toMatchObject({ on: "2026-09-07", action: "reminder" });
    expect(s.at(-1)).toMatchObject({ on: "2026-09-24", action: "suspend" });
    expect(dunningState("2026-09-10", "2026-09-05").stage).toBe("current");
    expect(dunningState("2026-09-10", "2026-09-11").stage).toBe("retrying");
    expect(dunningState("2026-09-10", "2026-09-30").stage).toBe("suspended");
  });
});

describe("VAT", () => {
  it("rounds per line, then sums (not invoice-level)", () => {
    const t = computeTax(
      [
        { quantity: 1, unitMinor: 333, discountMinor: 0 },
        { quantity: 1, unitMinor: 333, discountMinor: 0 },
        { quantity: 1, unitMinor: 333, discountMinor: 0 },
      ],
      500,
    );
    expect(t.lines.map((l) => l.taxMinor)).toEqual([17, 17, 17]);
    expect(t.tax).toBe(51); // invoice-level would give 50 (49.95)
    expect(t.total).toBe(999 + 51);
    expect(t.lines.reduce((s, l) => s + l.totalMinor, 0)).toBe(t.total);
  });

  it("applies KSA 15% and splits VAT-inclusive amounts back exactly", () => {
    const t = computeTax([{ quantity: 2, unitMinor: 12_345, discountMinor: 690 }], 1500);
    expect(t.net).toBe(24_000);
    expect(t.tax).toBe(3_600);
    const s = splitGross(10_500, 500);
    expect(s).toEqual({ net: 10_000, tax: 500 });
    const odd = splitGross(1_001, 1500);
    expect(odd.net + odd.tax).toBe(1_001);
  });

  it("credit notes reverse VAT proportionally and the last one closes it exactly", () => {
    const inv = { invoiceNet: 45_000, invoiceTax: 2_250 };
    const a = creditNoteSplit({
      ...inv,
      refundGross: 10_000,
      alreadyCreditedNet: 0,
      alreadyCreditedTax: 0,
    });
    expect(a.net + a.tax).toBe(10_000);
    const b = creditNoteSplit({
      ...inv,
      refundGross: 37_250,
      alreadyCreditedNet: a.net,
      alreadyCreditedTax: a.tax,
    });
    expect(a.tax + b.tax).toBe(2_250);
    expect(a.net + b.net).toBe(45_000);
    expect(() =>
      creditNoteSplit({
        ...inv,
        refundGross: 47_251,
        alreadyCreditedNet: 0,
        alreadyCreditedTax: 0,
      }),
    ).toThrow();
  });

  it("resolves the issuer and regime from the scope's (inherited) entity", () => {
    const ksa: BusinessEntity = {
      id: "ent_ksa",
      accountId: "acc_1",
      legalName: "Elite Aquatics Arabia Co.",
      country: "SA",
      type: "company",
      vatNumber: null,
      crNumber: "1010987654",
      address: "Riyadh",
      status: "active",
      assignedScopeIds: ["scp_org_aquatics"],
    };
    const issuer = resolveInvoiceIssuer("scp_riyadh", ["scp_org_aquatics"], [ksa]);
    expect(issuer?.regime.rateBps).toBe(1500);
    expect(issuer?.inheritedFrom).toBe("scp_org_aquatics");
    expect(issuer?.missing).toEqual(["VAT number"]);
    expect(resolveInvoiceIssuer("scp_x", [], [ksa])).toBeNull();
  });
});

describe("ZATCA", () => {
  it("formats amounts and validates VAT numbers", () => {
    expect(zatcaAmount(115_000)).toBe("1150.00");
    expect(zatcaAmount(5)).toBe("0.05");
    expect(zatcaAmount(-1_234)).toBe("-12.34");
    expect(isKsaVatNumber("300000000000003")).toBe(true);
    expect(isKsaVatNumber("100000000000003")).toBe(false);
  });

  it("encodes the QR as TLV base64 (tag, UTF-8 byte length, value)", () => {
    const qr = buildZatcaQr({
      sellerName: "Bobs Records",
      vatNumber: "310122393500003",
      timestamp: "2022-04-25T15:30:00Z",
      total: "1000.00",
      vatTotal: "150.00",
    });
    expect(qr).toBe(
      "AQxCb2JzIFJlY29yZHMCDzMxMDEyMjM5MzUwMDAwMwMUMjAyMi0wNC0yNVQxNTozMDowMFoEBzEwMDAuMDAFBjE1MC4wMA==",
    );
    const back = parseZatcaQr(qr);
    expect(back.get(1)).toBe("Bobs Records");
    expect(back.get(5)).toBe("150.00");
  });

  it("handles Arabic seller names (UTF-8 lengths, not characters)", () => {
    const qr = buildZatcaQr({
      sellerName: "أكاديمية النخبة",
      vatNumber: "300000000000003",
      timestamp: "2026-09-15T10:00:00Z",
      total: "115.00",
      vatTotal: "15.00",
    });
    const bytes = fromBase64(qr);
    expect(bytes[0]).toBe(1);
    expect(bytes[1]).toBe(new TextEncoder().encode("أكاديمية النخبة").length);
    expect(parseZatcaQr(qr).get(1)).toBe("أكاديمية النخبة");
    expect(toBase64(fromBase64(qr))).toBe(qr);
  });

  it("decodes Phase 2 binary tags 8–9 as base64, text tags as text", () => {
    const qr = buildZatcaQr({
      sellerName: "x",
      vatNumber: "300000000000003",
      timestamp: "2026-09-15T10:00:00",
      total: "115.00",
      vatTotal: "15.00",
      invoiceHash: "aGFzaA==",
      signature: "c2ln",
      publicKey: Uint8Array.from([0x30, 0xff, 0xfe]),
      certificateSignature: Uint8Array.from([0xc0, 0x80]),
    });
    const t = parseZatcaQr(qr);
    expect(t.get(6)).toBe("aGFzaA==");
    expect(t.get(8)).toBe(toBase64(Uint8Array.from([0x30, 0xff, 0xfe])));
    expect(t.get(9)).toBe(toBase64(Uint8Array.from([0xc0, 0x80])));
  });

  it("builds the invoice data model and demands a reference on credit notes", () => {
    const seller = {
      name: "Elite Aquatics Arabia Co.",
      vatNumber: "300000000000003",
      crNumber: "1010987654",
      address: {
        street: "King Fahd Rd",
        buildingNumber: "1234",
        district: "Al Olaya",
        city: "Riyadh",
        postalCode: "12211",
        country: "SA",
      },
    };
    expect(zatcaReadiness(seller)).toEqual([]);
    expect(zatcaReadiness({ ...seller, vatNumber: null, address: null })).toHaveLength(2);
    const inv = buildZatcaInvoice({
      uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10d",
      number: "EAA-1001",
      kind: "simplified",
      typeCode: 388,
      issuedAt: "2026-09-15T10:00:00.000Z",
      icv: 1,
      currency: "SAR",
      seller,
      buyer: null,
      rateBps: 1500,
      lines: [{ name: "Swim camp", quantity: 1, unitMinor: 100_000, discountMinor: 0 }],
    });
    expect(inv.transactionCode).toBe("0200000");
    expect(inv.totals).toEqual({ net: "1000.00", vat: "150.00", total: "1150.00" });
    expect(inv.previousInvoiceHash).toBe(ZATCA_FIRST_PIH);
    expect(parseZatcaQr(inv.qr).get(3)).toBe("2026-09-15T10:00:00Z");
    expect(() =>
      buildZatcaInvoice({
        ...inv,
        issuedAt: "2026-09-15T10:00:00Z",
        rateBps: 1500,
        typeCode: 381,
        lines: [],
      }),
    ).toThrow(/reference/);
  });
});

describe("Academorix Pay ledger (D6)", () => {
  it("the application fee is the plan's bps rounded half up, never above the payment", async () => {
    const { academorixPayFee } = await import("./ledger");
    expect(academorixPayFee(10_000, 150)).toBe(150);
    expect(academorixPayFee(18_900, 150)).toBe(284); // 283.5 → 284
    expect(academorixPayFee(18_900, 100)).toBe(189);
    expect(academorixPayFee(18_900, 75)).toBe(142); // 141.75 → 142
    expect(academorixPayFee(100, 150)).toBe(2); // 1.5 → 2
    expect(academorixPayFee(99, 150)).toBe(1); // 1.485 → 1
    expect(academorixPayFee(0, 150)).toBe(0);
    expect(academorixPayFee(1, 20_000)).toBe(1);
  });

  it("the fee rate follows the plan: trial = Pro, read-only / unknown / none = Starter", async () => {
    const { payFeeBpsFor } = await import("../academy-plans");
    expect(payFeeBpsFor("starter", "active")).toBe(150);
    expect(payFeeBpsFor("pro", "active")).toBe(100);
    expect(payFeeBpsFor("business", "active")).toBe(75);
    expect(payFeeBpsFor("enterprise", "active")).toBe(75); // "custom" on the pages → Business's
    expect(payFeeBpsFor("pro", "trialing")).toBe(100);
    expect(payFeeBpsFor("starter", "trialing")).toBe(100);
    expect(payFeeBpsFor("business", "read_only")).toBe(150);
    expect(payFeeBpsFor("mystery", "active")).toBe(150);
    expect(payFeeBpsFor(null, null)).toBe(150);
  });

  it("a refund gives back all of the application fee when full, a proportional part when partial", async () => {
    const { refundedApplicationFee } = await import("./ledger");
    expect(refundedApplicationFee(284, 18_900, 18_900)).toBe(284);
    expect(refundedApplicationFee(284, 18_900, 9_450)).toBe(142);
    expect(refundedApplicationFee(284, 18_900, 100)).toBe(1); // 1.50… → 1 (down)
    expect(refundedApplicationFee(0, 18_900, 18_900)).toBe(0);
    expect(() => refundedApplicationFee(1.5, 100, 100)).toThrow();
  });

  it("fee and payout transactions balance and move only the Stripe balance (cash)", async () => {
    const { assertBalanced, payoutEntries, platformFeeEntries } = await import("./ledger");
    for (const e of [
      platformFeeEntries(100, "AED"),
      payoutEntries(9_900, "AED"),
      payoutEntries(9_900, "AED", true),
    ])
      expect(() => assertBalanced(e)).not.toThrow();
    expect(platformFeeEntries(100, "AED")).toContainEqual({
      account: "cash",
      amountMinor: -100,
      currency: "AED",
    });
    const cash = (es: { account: string; amountMinor: number }[]) =>
      es.filter((e) => e.account === "cash").reduce((s, e) => s + e.amountMinor, 0);
    expect(cash([...payoutEntries(500, "AED"), ...payoutEntries(500, "AED", true)])).toBe(0);
  });
});
