import { describe, expect, it } from "vitest";

import {
  allocateCredits,
  creditExpiry,
  lotsToExpire,
  lotState,
  markUsesCredit,
  membershipCovers,
  packCredits,
  usableCredits,
  validityProblem,
  type CreditLot,
} from "./session-credits";

const lot = (
  id: string,
  remaining: number,
  expiresOn: string | null,
  grantedAt = "2026-09-01T08:00:00.000Z",
): CreditLot => ({
  id,
  remaining,
  expiresOn,
  grantedAt,
});

describe("session credits", () => {
  it("a pack grants sessions × quantity; a bad pack grants nothing", () => {
    expect(packCredits(10, 2)).toBe(20);
    expect(packCredits(null, 1)).toBe(0);
    expect(packCredits(5, 0)).toBe(0);
    expect(packCredits(0, 3)).toBe(0);
  });

  it("the last valid day is the grant day plus validity − 1; no validity never lapses", () => {
    expect(creditExpiry("2026-10-01", 90)).toBe("2026-12-29");
    expect(creditExpiry("2026-10-01", 1)).toBe("2026-10-01");
    expect(creditExpiry("2026-10-01", null)).toBeNull();
    expect(validityProblem(0)).toMatch(/1–/);
    expect(validityProblem(2.5)).toMatch(/1–/);
    expect(validityProblem(90)).toBeNull();
    expect(validityProblem(null)).toBeNull();
  });

  it("debits the lot that expires first, then the older lot; no expiry goes last", () => {
    const lots = [
      lot("never", 5, null, "2026-08-01T00:00:00.000Z"),
      lot("late", 3, "2026-12-31"),
      lot("soon", 2, "2026-10-20"),
      lot("soon-newer", 2, "2026-10-20", "2026-09-15T00:00:00.000Z"),
    ];
    expect(allocateCredits(lots, 1, "2026-10-01")).toEqual([{ lotId: "soon", units: 1 }]);
    expect(allocateCredits(lots, 4, "2026-10-01")).toEqual([
      { lotId: "soon", units: 2 },
      { lotId: "soon-newer", units: 2 },
    ]);
    expect(allocateCredits(lots, 6, "2026-10-01")).toEqual([
      { lotId: "soon", units: 2 },
      { lotId: "soon-newer", units: 2 },
      { lotId: "late", units: 2 },
    ]);
  });

  it("never uses an expired lot (the last day itself is still usable) and never half-debits", () => {
    const lots = [lot("old", 4, "2026-09-30"), lot("edge", 1, "2026-10-01")];
    expect(allocateCredits(lots, 1, "2026-10-01")).toEqual([{ lotId: "edge", units: 1 }]);
    expect(allocateCredits(lots, 2, "2026-10-01")).toBeNull();
    expect(allocateCredits(lots, 1, "2026-10-02")).toBeNull();
    expect(usableCredits(lots, "2026-10-01")).toBe(1);
    expect(usableCredits(lots, "2026-10-02")).toBe(0);
    expect(allocateCredits([], 1, "2026-10-01")).toBeNull();
    expect(allocateCredits(lots, 0, "2026-10-01")).toBeNull();
  });

  it("the expiry run writes off exactly what is left on lapsed lots", () => {
    const lots = [
      lot("a", 3, "2026-09-30"),
      lot("b", 0, "2026-09-01"),
      lot("c", 2, "2026-10-01"),
      lot("d", 7, null),
    ];
    expect(lotsToExpire(lots, "2026-10-01")).toEqual([{ lotId: "a", units: 3 }]);
    expect(lotsToExpire(lots, "2026-10-02")).toEqual([
      { lotId: "a", units: 3 },
      { lotId: "c", units: 2 },
    ]);
  });

  it("states a lot for display", () => {
    expect(lotState({ remaining: 2, expiresOn: "2026-12-01" }, "2026-10-01")).toBe("active");
    expect(lotState({ remaining: 0, expiresOn: "2026-12-01" }, "2026-10-01")).toBe("used");
    expect(lotState({ remaining: 2, expiresOn: "2026-09-01" }, "2026-10-01")).toBe("expired");
    expect(lotState({ remaining: 2, expiresOn: null }, "2030-01-01")).toBe("active");
  });

  it("only present and late attendances use a credit; a covering membership leaves them alone", () => {
    expect(["present", "late"].every(markUsesCredit)).toBe(true);
    expect(["absent", "excused", ""].some(markUsesCredit)).toBe(false);
    expect(membershipCovers([{ status: "active" }])).toBe(true);
    expect(membershipCovers([{ status: "past_due" }])).toBe(true);
    expect(membershipCovers([{ status: "cancelled" }, { status: "paused" }])).toBe(false);
    expect(membershipCovers([])).toBe(false);
  });
});
