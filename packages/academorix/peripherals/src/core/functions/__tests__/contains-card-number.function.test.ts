import { describe, expect, it } from "vitest";

import { containsCardNumber } from "../contains-card-number.function";

describe("containsCardNumber", () => {
  it("finds a full card number, grouped or not", () => {
    expect(containsCardNumber("4242424242424242")).toBe(true);
    expect(containsCardNumber("Card 4242 4242 4242 4242 approved")).toBe(true);
    expect(containsCardNumber("5555-5555-5555-4444")).toBe(true);
    expect(containsCardNumber("Amex 378282246310005")).toBe(true);
  });

  it("passes masked numbers, short references and digit runs that are not cards", () => {
    expect(containsCardNumber("Card •••• 4242")).toBe(false);
    expect(containsCardNumber("Receipt 000123")).toBe(false);
    expect(containsCardNumber("4242424242424241")).toBe(false); // fails Luhn
    expect(containsCardNumber("1234567812345670")).toBe(false); // passes Luhn, starts with 1
    expect(containsCardNumber("42424242424242424242")).toBe(false); // 20 digits
    expect(containsCardNumber("Total AED 1,250.00")).toBe(false);
  });
});
