import { describe, expect, it } from "vitest";

import {
  carryoverEntries,
  deferralEntries,
  deferredClassOf,
  deferredTarget,
  deferredTrueUp,
  lotReleased,
  revenueRecognitionOf,
} from "./deferred-revenue";
import { reverseEntries, unitMoves } from "./entitlements";
import { assertBalanced, ledgerAccountOf } from "./ledger";

describe("deferred revenue for session lots (spec 058 §6)", () => {
  it("releases V ÷ U per unit with the remainder on the last unit", () => {
    // AED 1,000.00 over 3 sessions: 333.33, 333.33, 333.34.
    expect(lotReleased(100_000, 3, 0)).toBe(0);
    expect(lotReleased(100_000, 3, 1)).toBe(33_333);
    expect(lotReleased(100_000, 3, 2)).toBe(66_666);
    expect(lotReleased(100_000, 3, 3)).toBe(100_000);
    expect(lotReleased(100_000, 3, 9)).toBe(100_000);
    expect(lotReleased(0, 3, 2)).toBe(0);
  });

  it("targets live units × unit value", () => {
    expect(deferredTarget(100_000, 3, 3)).toBe(100_000);
    expect(deferredTarget(100_000, 3, 1)).toBe(33_334);
    expect(deferredTarget(100_000, 3, 0)).toBe(0);
  });

  it("classifies a unit txn by the bucket it moved", () => {
    expect(deferredClassOf(unitMoves.consume("g", 1), "g")).toBe("consumed");
    expect(deferredClassOf(unitMoves.forfeit("g", 1), "g")).toBe("forfeited");
    expect(deferredClassOf(unitMoves.expire("g", 2), "g")).toBe("expired");
    expect(deferredClassOf(reverseEntries(unitMoves.consume("g", 1)), "g")).toBe("consumed");
    expect(deferredClassOf(unitMoves.reserve("g", 1), "g")).toBe("other");
    expect(deferredClassOf(unitMoves.consume("h", 1), "g")).toBe("other");
  });

  it("recognises on use, breaks on expiry, reverses on a correction — always balanced", () => {
    const base = { lotId: "g", valueMinor: 100_000, units: 3, currency: "AED" };
    const used = deferredTrueUp({ ...base, live: 2, deferredMinor: 100_000, cls: "consumed" })!;
    expect(used.kind).toBe("revenue_recognised");
    expect(used.entries).toEqual([
      { account: "deferred_revenue", amountMinor: 33_333, currency: "AED", lotId: "g" },
      { account: "revenue", amountMinor: -33_333, currency: "AED" },
    ]);
    assertBalanced(used.entries);

    const expired = deferredTrueUp({ ...base, live: 0, deferredMinor: 66_667, cls: "expired" })!;
    expect(expired.kind).toBe("deferred_breakage");
    expect(expired.entries[1]).toEqual({
      account: "breakage",
      amountMinor: -66_667,
      currency: "AED",
    });

    const back = deferredTrueUp({ ...base, live: 3, deferredMinor: 66_667, cls: "consumed" })!;
    expect(back.kind).toBe("revenue_reversed");
    expect(back.entries[0]!.amountMinor).toBe(-33_333);
    assertBalanced(back.entries);

    expect(deferredTrueUp({ ...base, live: 2, deferredMinor: 66_667, cls: "consumed" })).toBeNull();
  });

  it("defers and carries over in balanced postings on known accounts", () => {
    assertBalanced(deferralEntries("g", 5_000, "SAR"));
    assertBalanced(carryoverEntries("g", "h", 1_000, "SAR"));
    expect(ledgerAccountOf("deferred_revenue")).toBe("deferred_revenue");
  });

  it("reads the recognition setting with consumption as the default", () => {
    expect(revenueRecognitionOf("invoice")).toBe("invoice");
    expect(revenueRecognitionOf("consumption")).toBe("consumption");
    expect(revenueRecognitionOf(undefined)).toBe("consumption");
  });
});
