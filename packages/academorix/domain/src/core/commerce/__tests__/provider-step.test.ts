import { describe, expect, it } from "vitest";

import {
  academorixPayFee,
  computeTax,
  providerAmountProblem,
  providerStepMinor,
  roundToStepMinor,
} from "../index";

/* Audit 1, L8: KWD / BHD / OMR amounts sent to the card provider must end in 0 — decided once,
 * at price entry / invoice total, never at charge time. */

describe("three-decimal currencies end in 0 at the invoice, not at the charge", () => {
  it("the step is 10 for BHD / KWD / OMR, 1 elsewhere", () => {
    for (const c of ["BHD", "kwd", "OMR"]) expect(providerStepMinor(c)).toBe(10);
    for (const c of ["AED", "SAR", "USD", undefined]) expect(providerStepMinor(c)).toBe(1);
    expect(roundToStepMinor(12_345, 10)).toBe(12_350); // half-up
    expect(roundToStepMinor(12_344, 10)).toBe(12_340);
    expect(roundToStepMinor(-12_345, 10)).toBe(-12_350);
  });

  it("BHD 12.344 + 10% VAT: every figure ends in 0 and the rows add up", () => {
    const t = computeTax(
      [{ quantity: 1, unitMinor: 12_344, discountMinor: 0 }],
      1_000,
      undefined,
      "BHD",
    );
    expect(t.lines[0]).toMatchObject({ grossMinor: 12_340, netMinor: 12_340, taxMinor: 1_230 });
    expect(t.total).toBe(13_570);
    for (const v of [t.subtotal, t.discount, t.net, t.tax, t.total]) expect(v % 10).toBe(0);
    expect(t.total).toBe(t.lines.reduce((s, l) => s + l.totalMinor, 0));
    expect(providerAmountProblem(t.total, "BHD")).toBeNull();
  });

  it("gross entry and a discount keep net + VAT = total on the step; document rounding too", () => {
    const gross = computeTax(
      [{ quantity: 3, unitMinor: 10_507, discountMinor: 333 }],
      500,
      { entry: "gross", rounding: "line" },
      "OMR",
    );
    expect(gross.lines[0]!.netMinor + gross.lines[0]!.taxMinor).toBe(gross.lines[0]!.totalMinor);
    for (const v of [gross.total, gross.net, gross.tax, gross.discount]) expect(v % 10).toBe(0);
    const doc = computeTax(
      [
        { quantity: 1, unitMinor: 1_234, discountMinor: 0 },
        { quantity: 2, unitMinor: 5_551, discountMinor: 0 },
      ],
      500,
      { entry: "net", rounding: "document" },
      "KWD",
    );
    expect(doc.total % 10).toBe(0);
    expect(doc.total).toBe(doc.lines.reduce((s, l) => s + l.totalMinor, 0));
  });

  it("two-decimal currencies are unchanged", () => {
    const t = computeTax(
      [{ quantity: 1, unitMinor: 12_344, discountMinor: 0 }],
      500,
      undefined,
      "AED",
    );
    expect(t.tax).toBe(617);
    expect(computeTax([{ quantity: 1, unitMinor: 12_344, discountMinor: 0 }], 500).tax).toBe(617);
  });

  it("the application fee ends in 0 too, never above the payment; an odd amount is refused, not rounded", () => {
    expect(academorixPayFee(13_570, 150, "BHD")).toBe(200); // 203.55 → 204 → 200
    expect(academorixPayFee(10, 10_000, "KWD")).toBe(10);
    expect(academorixPayFee(13_570, 150)).toBe(204);
    expect(providerAmountProblem(13_575, "KWD")).toMatch(/must end in 0/);
    expect(providerAmountProblem(13_575, "AED")).toBeNull();
  });
});
