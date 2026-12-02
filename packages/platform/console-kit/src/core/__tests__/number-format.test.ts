import { describe, expect, it } from "vitest";
import { numberExample, numberLocaleFor, plainNumber } from "../number-format";

describe("number-format", () => {
  it("follows the UI language by default", () => {
    expect(numberLocaleFor("locale", "ar-AE-u-nu-arab")).toBe("ar-AE-u-nu-arab");
  });
  it("writes each fixed style with its marks", () => {
    expect(numberExample("comma-dot", "ar")).toBe("1,234.56");
    expect(numberExample("dot-comma", "en")).toBe("1.234,56");
    expect(numberExample("space-comma", "en").replace(/\s/g, " ")).toBe("1 234,56");
  });
  it("keeps the Digits choice under a fixed style", () => {
    expect(numberLocaleFor("comma-dot", "ar-u-nu-arab")).toBe("en-US-u-nu-arab");
  });
  it("exports a plain decimal point", () => {
    expect(plainNumber(1234.56)).toBe("1234.56");
  });
});
