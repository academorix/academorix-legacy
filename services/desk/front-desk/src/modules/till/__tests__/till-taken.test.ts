import { describe, expect, it } from "vitest";

import { tillAmountTaken, usableMinor } from "../functions/till-taken.function";

/*
 * MB-8 (ACA-743): the till keeps commerce's `deskTaken` only when it is a real figure. A zero, a
 * fraction, a negative or another currency falls back to what the desk asked for (the rounded cash
 * figure for cash), and with nothing usable there is no figure at all, never the unrounded amount due.
 */
const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });
const before = { cashDue: aed(13_000), invoice: { amountDue: aed(12_550) } };

describe("tillAmountTaken", () => {
  it("keeps commerce's figure when it is whole, positive and in the order's currency", () => {
    expect(
      tillAmountTaken({ method: "cash", currency: "AED", deskTaken: aed(13_000), before }),
    ).toBe(13_000);
    expect(
      tillAmountTaken({ method: "card_terminal", currency: "AED", deskTaken: aed(12_550), before }),
    ).toBe(12_550);
  });

  it("cash without a usable deskTaken keeps the rounded cash figure, not the amount due", () => {
    for (const deskTaken of [
      aed(0),
      aed(10.5),
      aed(-100),
      { amountMinor: 13_000, currency: "SAR" },
      undefined,
    ]) {
      expect(tillAmountTaken({ method: "cash", currency: "AED", deskTaken, before })).toBe(13_000);
    }
  });

  it("a terminal payment without a usable deskTaken keeps the amount due", () => {
    expect(
      tillAmountTaken({ method: "card_terminal", currency: "AED", deskTaken: aed(0), before }),
    ).toBe(12_550);
  });

  it("with nothing usable there is no figure", () => {
    expect(
      tillAmountTaken({
        method: "cash",
        currency: "AED",
        deskTaken: aed(0),
        before: { invoice: { amountDue: aed(12_550) } },
      }),
    ).toBeNull();
    expect(
      tillAmountTaken({
        method: "card_terminal",
        currency: "AED",
        deskTaken: null,
        before: { invoice: null },
      }),
    ).toBeNull();
  });

  it("usableMinor refuses unsafe integers", () => {
    expect(usableMinor(aed(Number.MAX_SAFE_INTEGER + 1), "AED")).toBeNull();
    expect(usableMinor(aed(1), "AED")).toBe(1);
  });
});
