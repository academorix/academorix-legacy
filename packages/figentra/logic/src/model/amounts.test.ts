import { describe, expect, it } from "vitest";
import { amountToMinor, money } from "@academorix/domain";

import { formatTotals, minorToInput, parseMinor, sumByCurrency } from "./amounts";

describe("parseMinor", () => {
  it("reads typed amounts into integer minor units", () => {
    expect(parseMinor("12.50", "AED")).toBe(1250);
    expect(parseMinor("12.5", "AED")).toBe(1250);
    expect(parseMinor("12", "AED")).toBe(1200);
    expect(parseMinor("0.05", "AED")).toBe(5);
    expect(parseMinor(".5", "AED")).toBe(50);
    expect(parseMinor("5.", "AED")).toBe(500);
    expect(parseMinor("007", "AED")).toBe(700);
  });

  it("uses the currency's own digits", () => {
    expect(parseMinor("1.234", "KWD")).toBe(1234);
    expect(parseMinor("1.2", "BHD")).toBe(1200);
    expect(parseMinor("1.234", "AED")).toBeNull();
  });

  it("accepts a comma as the decimal mark and as thousands separators", () => {
    expect(parseMinor("12,5", "AED")).toBe(1250);
    expect(parseMinor("12,50", "AED")).toBe(1250);
    expect(parseMinor("1,250.5", "AED")).toBe(125050);
    expect(parseMinor("1,234,567.89", "AED")).toBe(123456789);
    expect(parseMinor("1 250.5", "AED")).toBe(125050);
    expect(parseMinor("1 250.5", "AED")).toBe(125050);
  });

  it("refuses what is not an amount", () => {
    for (const bad of ["", " ", ".", "abc", "1.2.3", "-5", "+5", "1e3", "12 AED", "1.234"]) {
      expect(parseMinor(bad, "AED")).toBeNull();
    }
  });

  it("keeps the phone app's reading of a lone trailing comma group (a decimal mark)", () => {
    // "1,250" is "1.250": three decimals, so AED refuses it and KWD reads it as 1.250.
    expect(parseMinor("1,250", "AED")).toBeNull();
    expect(parseMinor("1,250", "KWD")).toBe(1250);
    // A comma that is not within three digits of the end is a thousands separator, whatever the grouping.
    expect(parseMinor("1,2345", "AED")).toBe(1234500);
  });

  it("never goes through a float: 1.005 and 0.1 + 0.2 shapes stay exact", () => {
    expect(parseMinor("1.005", "KWD")).toBe(1005);
    expect(parseMinor("0.29", "AED")).toBe(29);
    expect(parseMinor("1.15", "AED")).toBe(115);
    expect(parseMinor("4.35", "AED")).toBe(435);
  });

  it("refuses a value that is not a safe integer", () => {
    expect(parseMinor("99999999999999999", "AED")).toBeNull();
    expect(parseMinor("90071992547409.92", "AED")).toBeNull();
  });

  it("agrees with the domain's CSV parser on plain amounts", () => {
    for (const text of ["0", "1", "12.5", "99.99", "1000000.01"]) {
      expect(parseMinor(text, "AED")).toBe(amountToMinor(text, "AED"));
    }
    expect(parseMinor("1.234", "KWD")).toBe(amountToMinor("1.234", "KWD"));
  });
});

describe("minorToInput", () => {
  it("writes minor units as input text", () => {
    expect(minorToInput(1250, "AED")).toBe("12.50");
    expect(minorToInput(5, "AED")).toBe("0.05");
    expect(minorToInput(0, "AED")).toBe("0.00");
    expect(minorToInput(1234, "KWD")).toBe("1.234");
    expect(minorToInput(-5, "AED")).toBe("-0.05");
    expect(minorToInput(-123456, "AED")).toBe("-1234.56");
  });

  it("round-trips through parseMinor", () => {
    for (const minor of [0, 1, 99, 100, 123456, 9007199254740]) {
      expect(parseMinor(minorToInput(minor, "AED"), "AED")).toBe(minor);
      expect(parseMinor(minorToInput(minor, "OMR"), "OMR")).toBe(minor);
    }
  });
});

describe("sumByCurrency", () => {
  it("sums per currency in first-seen order and never across currencies", () => {
    expect(
      sumByCurrency([money(100, "AED"), money(5, "BHD"), money(250, "AED"), money(-50, "BHD")]),
    ).toEqual([money(350, "AED"), money(-45, "BHD")]);
  });

  it("is empty for an empty list and copies a single amount", () => {
    expect(sumByCurrency([])).toEqual([]);
    const a = money(7, "SAR");
    const [only] = sumByCurrency([a]);
    expect(only).toEqual(a);
    expect(only).not.toBe(a);
  });

  it("throws on a fractional amount instead of summing a float", () => {
    expect(() => sumByCurrency([{ amountMinor: 1.5, currency: "AED" }])).toThrow();
  });
});

describe("formatTotals", () => {
  it("joins the totals of each currency through formatMoney", () => {
    // formatMoney puts a no-break space between the code and the number.
    const plain = (text: string) => text.replace(/\u00a0/g, " ");
    expect(plain(formatTotals([money(120000, "AED")]))).toBe("AED 1,200.00");
    expect(plain(formatTotals([money(120000, "AED"), money(3000, "BHD")]))).toBe(
      "AED 1,200.00 + BHD 3.000",
    );
  });

  it("shows what the caller chose for an empty list", () => {
    expect(formatTotals([])).toBe("");
    expect(formatTotals([], { empty: "—" })).toBe("—");
  });
});
