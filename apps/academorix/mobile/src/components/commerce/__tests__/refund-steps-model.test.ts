import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { RefundView } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { refundSteps, showVatReturned } from "../refund-steps-model";

/* F36: the three steps of a refund, branch by branch, and the first-name rule for another guardian. */

const refund = (o: Partial<RefundView>): RefundView =>
  ({
    status: "pending_approval",
    requestedAt: "2026-11-01T09:00:00Z",
    decidedAt: null,
    processedAt: null,
    payout: null,
    ...o,
  }) as unknown as RefundView;

const states = (r: RefundView) => refundSteps(r).map((s) => `${s.id}:${s.state}`);

describe("refundSteps", () => {
  it("requested is always done; waiting for the academy's decision", () => {
    expect(states(refund({}))).toEqual(["requested:done", "approved:current", "sent:upcoming"]);
    expect(refundSteps(refund({}))[1]!.at).toBeNull();
  });

  it("approved once decided, with the decision time; the money is not sent yet", () => {
    const r = refund({ status: "approved" as never, decidedAt: "2026-11-02T10:00:00Z" });
    expect(states(r)).toEqual(["requested:done", "approved:done", "sent:upcoming"]);
    expect(refundSteps(r)[1]!.at).toBe("2026-11-02T10:00:00Z");
  });

  it("declined stops at the decision and never reaches sent", () => {
    const r = refund({ status: "rejected", decidedAt: "2026-11-02T10:00:00Z" });
    expect(states(r)).toEqual(["requested:done", "approved:stopped", "sent:upcoming"]);
    expect(refundSteps(r)[1]!.stoppedKey).toBe("mobile.labels.state.declined");
    expect(refundSteps(r)[2]!.at).toBeNull();
  });

  it("a failed card refund stops at sent with its own word", () => {
    const r = refund({ status: "failed", decidedAt: "2026-11-02T10:00:00Z" });
    expect(states(r)).toEqual(["requested:done", "approved:done", "sent:stopped"]);
    expect(refundSteps(r)[2]!.stoppedKey).toBe("mobile.labels.refund.failed");
  });

  it("a processed card or wallet refund is sent, dated by its processing time", () => {
    const r = refund({
      status: "processed",
      decidedAt: "2026-11-02T10:00:00Z",
      processedAt: "2026-11-02T11:00:00Z",
    });
    expect(states(r)).toEqual(["requested:done", "approved:done", "sent:done"]);
    expect(refundSteps(r)[2]!.at).toBe("2026-11-02T11:00:00Z");
  });

  it("a cash or transfer refund the academy has not paid out yet is NOT sent: it waits with its note", () => {
    const r = refund({
      status: "processed",
      decidedAt: "2026-11-02T10:00:00Z",
      processedAt: "2026-11-02T11:00:00Z",
      payout: { status: "pending" } as never,
    });
    expect(states(r)).toEqual(["requested:done", "approved:done", "sent:current"]);
    expect(refundSteps(r)[2]!.noteKey).toBe("mobile.refund.step.payout");
    expect(refundSteps(r)[2]!.at).toBeNull();
  });

  it("once paid out, sent is done and dated by the payout, not the processing", () => {
    const r = refund({
      status: "processed",
      decidedAt: "2026-11-02T10:00:00Z",
      processedAt: "2026-11-02T11:00:00Z",
      payout: { status: "paid", paidOutAt: "2026-11-05T12:00:00Z" } as never,
    });
    expect(states(r)).toEqual(["requested:done", "approved:done", "sent:done"]);
    expect(refundSteps(r)[2]!.at).toBe("2026-11-05T12:00:00Z");
  });
});

describe("showVatReturned (VAT is returned only once the refund really settled)", () => {
  const note = { tax: { amountMinor: 500, currency: "AED" } } as never;
  const settled = { status: "processed" as const, creditNote: note };

  it("a processed card refund with a credit note shows the VAT", () => {
    expect(showVatReturned(refund(settled))).toBe(true);
  });

  it("a failed card refund never shows it", () => {
    expect(showVatReturned(refund({ ...settled, status: "failed" }))).toBe(false);
  });

  it("a processed manual refund whose payout is pending does not show it yet", () => {
    const payout = { status: "pending" } as never;
    expect(showVatReturned(refund({ ...settled, payout }))).toBe(false);
  });

  it("a processed manual refund whose payout is paid shows it", () => {
    const payout = { status: "paid", paidOutAt: "2026-11-05T12:00:00Z" } as never;
    expect(showVatReturned(refund({ ...settled, payout }))).toBe(true);
  });

  it("a rejected or waiting refund does not show it", () => {
    expect(showVatReturned(refund({ ...settled, status: "rejected" }))).toBe(false);
    expect(showVatReturned(refund({ ...settled, status: "pending_approval" }))).toBe(false);
  });

  it("no credit note, or one with no VAT, shows nothing", () => {
    expect(showVatReturned(refund({ status: "processed", creditNote: null }))).toBe(false);
    const zero = { tax: { amountMinor: 0, currency: "AED" } } as never;
    expect(showVatReturned(refund({ status: "processed", creditNote: zero }))).toBe(false);
  });
});

describe("another guardian reads the payer by first name only (D5, shared card)", () => {
  const src = readFileSync(resolve(__dirname, "..", "..", "family", "payer-note.tsx"), "utf8");

  it("the read-only line and its spoken label use firstName, never a family name", () => {
    expect(src).toContain("payer?.firstName");
    expect(src).not.toMatch(/lastName|fullName|\.name\b/);
  });

  it("the payer sees 'You pay' and no name at all", () => {
    expect(src).toContain("mobile.family.payerNote.you");
  });
});
