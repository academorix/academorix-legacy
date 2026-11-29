import { describe, expect, it } from "vitest";

import { minorMoneySchema } from "../minor-money.schema";

describe("minorMoneySchema", () => {
  it("takes integer minor units and an ISO 4217 code", () => {
    expect(minorMoneySchema.parse({ amountMinor: 12_000, currency: "AED" })).toEqual({
      amountMinor: 12_000,
      currency: "AED",
    });
    expect(minorMoneySchema.parse({ amountMinor: -500, currency: "QAR" }).amountMinor).toBe(-500);
  });

  it("refuses floats, unsafe integers, strings and bad codes", () => {
    for (const money of [
      { amountMinor: 120.5, currency: "AED" },
      { amountMinor: 2 ** 53, currency: "AED" },
      { amountMinor: "12000", currency: "AED" },
      { amountMinor: 1, currency: "aed" },
      { amountMinor: 1, currency: "AEDX" },
      { amountMinor: 1, currency: "AED", formatted: "AED 0.01" },
    ])
      expect(minorMoneySchema.safeParse(money).success).toBe(false);
  });
});
