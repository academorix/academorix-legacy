import { describe, expect, it } from "vitest";

import { isEscposText } from "../is-escpos-text.function";

describe("isEscposText", () => {
  it("is true for printable ASCII only", () => {
    expect(isEscposText(["Total AED 120.00", "Thank you!"])).toBe(true);
    expect(isEscposText([])).toBe(true);
  });

  it("is false for Arabic, accents, symbols outside ASCII and control characters", () => {
    expect(isEscposText(["المجموع"])).toBe(false);
    expect(isEscposText(["José"])).toBe(false);
    expect(isEscposText(["€ 12"])).toBe(false);
    expect(isEscposText(["a\u001bp"])).toBe(false);
  });
});
