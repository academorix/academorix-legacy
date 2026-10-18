import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { freezeReporting, storeEcbRates } from "./fx";
import { getOrm } from "./orm";

/*
 * Row 2.48 — the reporting conversion frozen on an invoice / refund: same currency is rate 1,
 * another takes the latest cached ECB day on or before the transaction (GCC currencies through
 * their USD peg), and with no rate everything stays null.
 */

const freeze = async (amountMinor: number, from: string, to: string, at: string) =>
  withGlobal(await getOrm(), (em) => freezeReporting(em, amountMinor, from, to, new Date(at)));

describe("freezeReporting", () => {
  it("is the identity in the reporting currency", async () => {
    const r = await freeze(12_345, "AED", "AED", "2026-10-16T10:00:00Z");
    expect(r).toMatchObject({
      reportingCurrency: "AED",
      fxRateToReporting: 1,
      reportingAmountMinor: 12_345,
      fxRateSource: "identity",
    });
  });

  it("takes the latest ECB day on or before the transaction", async () => {
    await storeEcbRates({ day: "1999-01-04", perEur: { EUR: 1, USD: 1.08 } });
    await storeEcbRates({ day: "1999-01-06", perEur: { EUR: 1, USD: 1.2, GBP: 0.84 } });
    // GBP is quoted only on the later day: the earlier one is what applied on the 5th.
    expect((await freeze(1_000, "GBP", "AED", "1999-01-05T12:00:00Z")).fxRateSource).toBeNull();
    expect((await freeze(1_000, "GBP", "AED", "1999-01-06T12:00:00Z")).fxRateSource).toBe("ecb");
    const r = await freeze(100_000, "SAR", "AED", "1999-01-05T12:00:00Z");
    expect(r).toMatchObject({
      reportingCurrency: "AED",
      fxRateToReporting: 0.97933333,
      reportingAmountMinor: 97_933,
      fxRateSource: "ecb",
    });
  });

  it("stays null without a rate", async () => {
    expect(await freeze(100_000, "SAR", "AED", "1990-01-01T00:00:00Z")).toEqual({
      reportingCurrency: null,
      fxRateToReporting: null,
      reportingAmountMinor: null,
      fxRateSource: null,
      fxFetchedAt: null,
    });
    const kwd = await freeze(1_000, "KWD", "AED", "1999-01-05T12:00:00Z");
    expect(kwd.reportingAmountMinor).toBeNull();
  });
});
