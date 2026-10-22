import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { needsReview, tillPhase, zReportLines } from "./till-model";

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
