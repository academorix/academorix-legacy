import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  closeNeedsConfirm,
  closeVariance,
  needsReview,
  tillFormErrors,
  tillPhase,
  zReportLines,
} from "../till-model";

const can = { run: true, review: false };
const session = (status: "open" | "pending_review" | "closed") =>
  ({ status }) as unknown as NonNullable<Parameters<typeof tillPhase>[0]["session"]>;

describe("tillPhase", () => {
  it("hides the till from a role that can neither run nor review one", () => {
    assert.equal(tillPhase({ session: null, can: { run: false, review: false } }), "hidden");
  });
  it("is closed with no session or a closed one", () => {
    assert.equal(tillPhase({ session: null, can }), "closed");
    assert.equal(tillPhase({ session: session("closed"), can }), "closed");
  });
  it("follows the session while open or waiting for review", () => {
    assert.equal(tillPhase({ session: session("open"), can }), "open");
    assert.equal(tillPhase({ session: session("pending_review"), can }), "pending_review");
  });
  it("shows a reviewer-only role the closed state", () => {
    assert.equal(tillPhase({ session: null, can: { run: false, review: true } }), "closed");
  });
});

describe("needsReview", () => {
  it("flags a short or over count beyond the threshold, not at it", () => {
    assert.equal(needsReview(-501, 500), true);
    assert.equal(needsReview(501, 500), true);
    assert.equal(needsReview(-500, 500), false);
    assert.equal(needsReview(0, 500), false);
  });
});

describe("closeVariance (X9: the till's variance)", () => {
  it("is counted minus expected on close: over is positive, short is negative", () => {
    assert.equal(closeVariance("close", 12500, 12000), 500);
    assert.equal(closeVariance("close", 11000, 12000), -1000);
    assert.equal(closeVariance("close", 12000, 12000), 0);
  });
  it("is 0 before a count is typed, and for every other action", () => {
    assert.equal(closeVariance("close", null, 12000), 0);
    assert.equal(closeVariance("cash_in", 500, 12000), 0);
    assert.equal(closeVariance("open", 10000, 0), 0);
  });
});

describe("tillFormErrors", () => {
  it("a variance on close needs a reason; an exact count does not", () => {
    assert.deepEqual(tillFormErrors("close", 11000, "", -1000), { note: "reason" });
    assert.deepEqual(tillFormErrors("close", 11000, "Coins short", -1000), {});
    assert.deepEqual(tillFormErrors("close", 12000, "", 0), {});
  });
  it("cash in and out need an amount above zero and a note; open takes a zero float", () => {
    assert.deepEqual(tillFormErrors("cash_out", 0, "", 0), { amount: "amount", note: "note" });
    assert.deepEqual(tillFormErrors("cash_in", 500, "Change", 0), {});
    assert.deepEqual(tillFormErrors("open", 0, "", 0), {});
    assert.deepEqual(tillFormErrors("open", null, "", 0), { amount: "amount" });
    assert.deepEqual(tillFormErrors("close", -1, "x", 0), { amount: "amount" });
  });
});

describe("closeNeedsConfirm (X9: the close confirm)", () => {
  it("asks before a close is sent, once; no other action asks", () => {
    assert.equal(closeNeedsConfirm("close", false), true);
    assert.equal(closeNeedsConfirm("close", true), false);
    assert.equal(closeNeedsConfirm("cash_in", false), false);
    assert.equal(closeNeedsConfirm("open", false), false);
  });
});

describe("zReportLines", () => {
  const m = (amountMinor: number) => ({ amountMinor, currency: "AED" });
  const day = {
    totals: {
      float: m(10000),
      cashIn: m(2000),
      cashOut: m(1500),
      cashTaken: m(30000),
      cardTaken: m(45000),
      payments: 7,
      expectedCash: m(40500),
    },
    counted: m(40000),
    variance: m(-500),
  };
  it("lists the totals in print order with cash out as money leaving the drawer", () => {
    const lines = zReportLines(day);
    assert.deepEqual(
      lines.map((l) => l.key),
      [
        "float",
        "cashIn",
        "cashOut",
        "cashTaken",
        "cardTaken",
        "expectedCash",
        "counted",
        "variance",
      ],
    );
    assert.equal(lines[2]!.money.amountMinor, -1500);
    assert.equal(lines[7]!.money.amountMinor, -500);
  });
  it("never flips an already negative cash out back to positive", () => {
    const lines = zReportLines({ ...day, totals: { ...day.totals, cashOut: m(-1500) } });
    assert.equal(lines[2]!.money.amountMinor, -1500);
  });
});
