import { describe, expect, it } from "vitest";

import {
  addressLine,
  addressProblem,
  isIsoDay,
  isZatcaB2b,
  poProblem,
  poRemaining,
  sharesOn,
  splitCharge,
  splitProblem,
  splitTotalOk,
  tidyAddress,
  windowProblem,
  type DatedShare,
  type PurchaseOrderState,
  type SchoolAddress,
  type SplitRow,
} from "../actions/school-split";

const pct = (value: number, validFrom: string, validTo: string | null = null): SplitRow => ({
  splitKind: "percent",
  splitValue: value,
  validFrom,
  validTo,
});

describe("splitProblem", () => {
  it("accepts a whole percent 1 to 100 and a positive whole fixed amount", () => {
    expect(splitProblem("percent", 1)).toBeNull();
    expect(splitProblem("percent", 100)).toBeNull();
    expect(splitProblem("fixed_minor", 25_000)).toBeNull();
  });

  it("refuses a float, zero, a negative, a percent above 100 and an unknown kind", () => {
    expect(splitProblem("percent", 12.5)).not.toBeNull();
    expect(splitProblem("percent", 0)).not.toBeNull();
    expect(splitProblem("percent", 101)).not.toBeNull();
    expect(splitProblem("fixed_minor", -5)).not.toBeNull();
    expect(splitProblem("fixed_minor", 10.5)).not.toBeNull();
    expect(splitProblem("fixed_minor", 2_147_483_648)).not.toBeNull();
    expect(splitProblem("share", 50)).not.toBeNull();
    expect(splitProblem("percent", "50")).not.toBeNull();
  });
});

describe("dates", () => {
  it("accepts real calendar days only", () => {
    expect(isIsoDay("2026-09-01")).toBe(true);
    expect(isIsoDay("2026-02-30")).toBe(false);
    expect(isIsoDay("01/09/2026")).toBe(false);
    expect(isIsoDay(20260901)).toBe(false);
  });

  it("an end before the start is refused; an open end is fine", () => {
    expect(windowProblem("2026-09-01", null)).toBeNull();
    expect(windowProblem("2026-09-01", "2026-09-01")).toBeNull();
    expect(windowProblem("2026-09-01", "2026-08-31")).not.toBeNull();
    expect(windowProblem("nope", null)).not.toBeNull();
  });
});

describe("splitTotalOk", () => {
  it("two shares that add up to 100 on the same days pass; 101 does not", () => {
    expect(splitTotalOk([pct(60, "2026-09-01")], pct(40, "2026-09-01"))).toBe(true);
    expect(splitTotalOk([pct(60, "2026-09-01")], pct(41, "2026-09-01"))).toBe(false);
  });

  it("shares on days that do not overlap never add up", () => {
    const first = pct(80, "2026-09-01", "2026-12-31");
    expect(splitTotalOk([first], pct(80, "2027-01-01"))).toBe(true);
    // The day after the first one ends, and the day it ends (inclusive) counts as overlap.
    expect(splitTotalOk([first], pct(80, "2026-12-31"))).toBe(false);
  });

  it("an existing share that starts inside the candidate's window counts", () => {
    const later = pct(70, "2026-11-01");
    expect(splitTotalOk([later], pct(40, "2026-09-01"))).toBe(false);
    expect(splitTotalOk([later], pct(40, "2026-09-01", "2026-10-31"))).toBe(true);
  });

  it("fixed amounts neither count nor are limited", () => {
    const fixed: SplitRow = {
      splitKind: "fixed_minor",
      splitValue: 50_000,
      validFrom: "2026-09-01",
      validTo: null,
    };
    expect(splitTotalOk([pct(100, "2026-09-01")], fixed)).toBe(true);
    expect(splitTotalOk([fixed], pct(100, "2026-09-01"))).toBe(true);
  });

  it("with no other shares a lone 100 percent passes", () => {
    expect(splitTotalOk([], pct(100, "2026-09-01"))).toBe(true);
  });
});

const share = (
  accountId: string,
  splitKind: "percent" | "fixed_minor",
  splitValue: number,
  validFrom = "2026-09-01",
  validTo: string | null = null,
): DatedShare => ({ accountId, splitKind, splitValue, validFrom, validTo });

describe("sharesOn", () => {
  it("keeps per account the row valid that day with the latest first day, sorted by account", () => {
    const rows = [
      share("bac_b", "percent", 30, "2026-09-01"),
      share("bac_a", "percent", 20, "2026-09-01"),
      share("bac_a", "percent", 40, "2026-10-01"),
      share("bac_c", "fixed_minor", 5_000, "2026-09-01", "2026-09-30"),
    ];
    expect(sharesOn(rows, "2026-10-15").map((r) => [r.accountId, r.splitValue])).toEqual([
      ["bac_a", 40],
      ["bac_b", 30],
    ]);
    expect(sharesOn(rows, "2026-09-15").map((r) => [r.accountId, r.splitValue])).toEqual([
      ["bac_a", 20],
      ["bac_b", 30],
      ["bac_c", 5_000],
    ]);
  });

  it("a row before its first day or after its last applies nowhere", () => {
    expect(sharesOn([share("bac_a", "percent", 50, "2026-12-01")], "2026-11-30")).toEqual([]);
    expect(
      sharesOn([share("bac_a", "percent", 50, "2026-09-01", "2026-09-30")], "2026-10-01"),
    ).toEqual([]);
  });
});

describe("splitCharge", () => {
  it("takes the percent first (floored), then fixed amounts, and the family pays the rest", () => {
    const out = splitCharge(100_001, [
      share("bac_fixed", "fixed_minor", 30_000),
      share("bac_pct", "percent", 50),
    ]);
    expect(out.shares).toEqual([
      { accountId: "bac_pct", splitKind: "percent", splitValue: 50, shareMinor: 50_000 },
      { accountId: "bac_fixed", splitKind: "fixed_minor", splitValue: 30_000, shareMinor: 30_000 },
    ]);
    expect(out.familyMinor).toBe(20_001);
  });

  it("school shares plus the family's part always equal the charge", () => {
    for (const charge of [1, 7, 99, 101, 12_345, 1_000_000_007]) {
      const out = splitCharge(charge, [
        share("a", "percent", 33),
        share("b", "percent", 33),
        share("c", "fixed_minor", 10),
      ]);
      const total = out.shares.reduce((s, x) => s + x.shareMinor, 0) + out.familyMinor;
      expect(total).toBe(charge);
      expect(out.familyMinor).toBeGreaterThanOrEqual(0);
    }
  });

  it("a fixed amount larger than what is left is capped and the family pays nothing", () => {
    const out = splitCharge(10_000, [share("a", "percent", 60), share("b", "fixed_minor", 9_000)]);
    expect(out.shares.map((s) => s.shareMinor)).toEqual([6_000, 4_000]);
    expect(out.familyMinor).toBe(0);
  });

  it("a share that comes to zero is dropped (1 percent of 50 fils)", () => {
    const out = splitCharge(50, [share("a", "percent", 1)]);
    expect(out.shares).toEqual([]);
    expect(out.familyMinor).toBe(50);
  });

  it("no share: the family pays the whole charge", () => {
    expect(splitCharge(12_500, [])).toEqual({ shares: [], familyMinor: 12_500 });
  });

  it("refuses a charge that is not a positive whole number of minor units", () => {
    expect(() => splitCharge(0, [])).toThrow(RangeError);
    expect(() => splitCharge(10.5, [])).toThrow(RangeError);
    expect(() => splitCharge(-1, [])).toThrow(RangeError);
  });
});

describe("purchase orders", () => {
  const po = (over: Partial<PurchaseOrderState> = {}): PurchaseOrderState => ({
    status: "open",
    validFrom: "2026-09-01",
    validTo: "2027-06-30",
    capMinor: 100_000,
    drawnMinor: 60_000,
    ...over,
  });

  it("the cap is hard: drawn + this invoice may reach it, never pass it", () => {
    expect(poProblem(po(), "2026-10-01", 40_000)).toBeNull();
    expect(poProblem(po(), "2026-10-01", 40_001)).toBe("over_cap");
    expect(poProblem(po({ capMinor: null }), "2026-10-01", 10_000_000)).toBeNull();
  });

  it("a closed order or a day outside its dates is refused", () => {
    expect(poProblem(po({ status: "closed" }), "2026-10-01", 1)).toBe("closed");
    expect(poProblem(po(), "2026-08-31", 1)).toBe("not_yet_valid");
    expect(poProblem(po(), "2027-07-01", 1)).toBe("expired");
    expect(poProblem(po({ validTo: null }), "2030-01-01", 1)).toBeNull();
  });

  it("what is left never falls below zero; no limit means null", () => {
    expect(poRemaining({ capMinor: 100_000, drawnMinor: 60_000 })).toBe(40_000);
    expect(poRemaining({ capMinor: 100, drawnMinor: 150 })).toBe(0);
    expect(poRemaining({ capMinor: null, drawnMinor: 10 })).toBeNull();
  });
});

describe("school address", () => {
  const address: SchoolAddress = {
    street: " King Fahd Road ",
    buildingNumber: "1234",
    district: "Al Olaya",
    city: "Riyadh",
    postalCode: "12211",
    country: "sa",
  };

  it("needs every part, a two-letter country and a short additional number", () => {
    expect(addressProblem(address)).toBeNull();
    expect(addressProblem({ ...address, district: " " })).not.toBeNull();
    expect(addressProblem({ ...address, country: "SAU" })).not.toBeNull();
    expect(addressProblem({ ...address, additionalNumber: "x".repeat(21) })).not.toBeNull();
  });

  it("is tidied and printed on one line", () => {
    const tidy = tidyAddress({ ...address, additionalNumber: " " });
    expect(tidy).toEqual({
      street: "King Fahd Road",
      buildingNumber: "1234",
      district: "Al Olaya",
      city: "Riyadh",
      postalCode: "12211",
      country: "SA",
    });
    expect(addressLine(tidy)).toBe("King Fahd Road 1234, Al Olaya, Riyadh 12211, SA");
    expect(addressLine({ ...tidy, additionalNumber: "8228" })).toBe(
      "King Fahd Road 1234 (8228), Al Olaya, Riyadh 12211, SA",
    );
  });

  it("a ZATCA standard (B2B) invoice needs a Saudi VAT number and an address", () => {
    const tidy = tidyAddress(address);
    expect(isZatcaB2b("310122393500003", tidy)).toBe(true);
    expect(isZatcaB2b("310122393500003", null)).toBe(false);
    expect(isZatcaB2b("100123456700003", tidy)).toBe(false);
    expect(isZatcaB2b(null, tidy)).toBe(false);
  });
});
