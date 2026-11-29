import { describe, expect, it } from "vitest";

import {
  cleanCodeInput,
  codeCells,
  codeGroups,
  digitCells,
  isComplete,
  latinDigits,
  nextCells,
  withSeparators,
} from "../code-cells";

describe("latinDigits", () => {
  it("turns Arabic-Indic and Persian digits into Latin digits and leaves the rest", () => {
    expect(latinDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(latinDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
    expect(latinDigits("AB-١٢-cd")).toBe("AB-12-cd");
    expect(latinDigits("")).toBe("");
  });
});

describe("cleanCodeInput", () => {
  it("drops zero-width and bidi marks, converts digits, trims", () => {
    expect(cleanCodeInput(" \u200F١٢\u200C٣ ")).toBe("123");
    expect(cleanCodeInput("1\u200B2\uFEFF3")).toBe("123");
  });
});

describe("digitCells (a TOTP or a PIN)", () => {
  it("takes Arabic and Persian digits, drops separators and letters, cuts to the length", () => {
    expect(digitCells("١٢٣ ٤٥٦", 6)).toBe("123456");
    expect(digitCells("123-456", 6)).toBe("123456");
    expect(digitCells("۱۲۳۴۵۶۷۸", 6)).toBe("123456");
    expect(digitCells("12ab34", 6)).toBe("1234");
    expect(digitCells("123456", 0)).toBe("");
    expect(digitCells("123456", -3)).toBe("");
  });
});

describe("free-format codes", () => {
  const format = "NYSA-DEMO-•••• 41K";

  it("splits a format into groups and puts cells back with its separators", () => {
    expect(codeGroups(format)).toEqual(["NYSA", "DEMO", "••••", "41K"]);
    expect(withSeparators("NYSA-DEMO-7Q4K-41K", "NYSADEMO7Q4K41K")).toBe("NYSA-DEMO-7Q4K-41K");
    expect(withSeparators("NYSA-DEMO-7Q4K-41K", "NYSADE")).toBe("NYSA-DE");
    expect(withSeparators("AB-CD", "")).toBe("");
  });

  it("reads the cells of a pasted code, upper-cased, with Arabic digits converted", () => {
    expect(codeCells("nysa-demo-7q4k-41k")).toBe("NYSADEMO7Q4K41K");
    expect(codeCells("NYSA-DEMO-٧Q٤K-٤١K")).toBe("NYSADEMO7Q4K41K");
    expect(codeCells("AB\u200F-CD")).toBe("ABCD");
  });

  it("nextCells cuts to the size and refuses a character a cell cannot hold", () => {
    expect(nextCells("abcd12", 4)).toBe("ABCD");
    expect(nextCells("ab٣", 6)).toBe("AB3");
    expect(nextCells("ab!", 6)).toBeNull();
    expect(nextCells("ab c", 6)).toBeNull();
    expect(nextCells("", 4)).toBe("");
  });

  it("isComplete counts every cell of the format", () => {
    expect(isComplete("AB-CD", "ABCD")).toBe(true);
    expect(isComplete("AB-CD", "ABC")).toBe(false);
    expect(isComplete("AB-CD", "ABCDE")).toBe(false);
  });
});
