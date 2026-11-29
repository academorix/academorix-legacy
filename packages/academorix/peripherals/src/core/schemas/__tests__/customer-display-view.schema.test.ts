import { describe, expect, it } from "vitest";

import { customerDisplayViewSchema } from "../customer-display-view.schema";

const AED = (amountMinor: number) => ({ amountMinor, currency: "AED" });

describe("customerDisplayViewSchema", () => {
  it("takes lines and a total in minor units and a message", () => {
    const view = {
      lines: [{ label: "Term fee, Under 10s", amount: AED(45_000) }],
      total: AED(45_000),
      message: "يرجى النقر على بطاقتك",
    };
    expect(customerDisplayViewSchema.parse(view)).toEqual(view);
    expect(customerDisplayViewSchema.parse({ lines: [], total: null, message: null }).total).toBe(
      null,
    );
  });

  it("refuses formatted money, a card number, control characters and too many lines", () => {
    expect(
      customerDisplayViewSchema.safeParse({
        lines: [{ label: "Fee", amount: "AED 450.00" }],
        total: null,
        message: null,
      }).success,
    ).toBe(false);
    expect(
      customerDisplayViewSchema.safeParse({ lines: [], total: null, message: "4242424242424242" })
        .success,
    ).toBe(false);
    expect(
      customerDisplayViewSchema.safeParse({ lines: [], total: null, message: "hi\u001b[2J" })
        .success,
    ).toBe(false);
    expect(
      customerDisplayViewSchema.safeParse({
        lines: Array.from({ length: 101 }, () => ({ label: "x", amount: AED(1) })),
        total: null,
        message: null,
      }).success,
    ).toBe(false);
  });
});
