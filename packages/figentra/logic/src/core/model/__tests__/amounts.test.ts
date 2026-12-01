import { describe, expect, it } from "vitest";
import { amountToMinor, money } from "@academorix/domain";

import { formatTotals, minorToInput, parseMinor, sumByCurrency } from "../amounts";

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

  it("reads one comma as the decimal mark when one or two digits follow", () => {
    expect(parseMinor("12,5", "AED")).toBe(1250);
    expect(parseMinor("12,50", "AED")).toBe(1250);
    expect(parseMinor("12,5", "BHD")).toBe(12500);
    expect(parseMinor("0,05", "AED")).toBe(5);
    expect(parseMinor("5,", "AED")).toBe(500);
  });

  it("reads repeated marks of one kind as thousands, never as a decimal", () => {
    expect(parseMinor("1,250,000", "AED")).toBe(125000000);
    expect(parseMinor("1,250,000", "BHD")).toBe(1250000000);
    expect(parseMinor("1.250.000", "KWD")).toBe(1250000000);
    expect(parseMinor("12,345,678", "AED")).toBe(1234567800);
  });

  it("takes the last of '.' and ',' as the decimal mark when both appear", () => {
    expect(parseMinor("1,250.5", "AED")).toBe(125050);
    expect(parseMinor("1.250,5", "AED")).toBe(125050);
    expect(parseMinor("1,234,567.89", "AED")).toBe(123456789);
    expect(parseMinor("1.234.567,89", "AED")).toBe(123456789);
    expect(parseMinor("1,500.5", "BHD")).toBe(1500500);
    expect(parseMinor("1,500.125", "KWD")).toBe(1500125);
  });

  it("reads 'N,ddd' as thousands for two-decimal currencies and refuses it for three-decimal ones", () => {
    expect(parseMinor("1,250", "AED")).toBe(125000);
    expect(parseMinor("1,500", "SAR")).toBe(150000);
    expect(parseMinor("1,500", "BHD")).toBeNull();
    expect(parseMinor("1,250", "KWD")).toBeNull();
    expect(parseMinor("1.500", "BHD")).toBe(1500);
  });

  it("ignores spaces, also no-break ones", () => {
    expect(parseMinor("1 250.5", "AED")).toBe(125050);
    expect(parseMinor("1\u00a0250,5", "AED")).toBe(125050);
    expect(parseMinor(" 12.50 ", "AED")).toBe(1250);
  });

  it("reads Arabic-Indic digits and marks", () => {
    expect(parseMinor("١٢٫٥٠", "AED")).toBe(1250);
    expect(parseMinor("١٬٢٥٠٫٥", "AED")).toBe(125050);
    expect(parseMinor("۱۲٫۵", "AED")).toBe(1250);
  });

  it("refuses what is not an amount", () => {
    for (const bad of [
      "",
      " ",
      ".",
      ",",
      "abc",
      "1.2.3",
      "-5",
      "+5",
      "1e3",
      "12 AED",
      "1.234",
      "1,5,0",
      "1,2,3",
      "1,2345",
      "1,25,000",
      "12,3456",
      "0,500,000",
      "1,250,000.5.5",
      "1.2,3.4",
    ]) {
      expect(parseMinor(bad, "AED"), bad).toBeNull();
    }
  });

  it("never reads grouped digits as a different amount than the same digits ungrouped", () => {
    for (const c of ["AED", "SAR", "USD", "BHD", "KWD", "OMR", "JOD"]) {
      expect(parseMinor("1,250,000", c)).toBe(parseMinor("1250000", c));
      expect(parseMinor("12,345,678.5", c)).toBe(parseMinor("12345678.5", c));
    }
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

  it("throws a clear error for a number that is not a safe integer of minor units", () => {
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      -(Number.MAX_SAFE_INTEGER + 1),
      1e21,
      1.5,
    ]) {
      expect(() => minorToInput(bad, "AED"), String(bad)).toThrow(RangeError);
      expect(() => minorToInput(bad, "AED"), String(bad)).toThrow(
        /not a safe integer of minor units/,
      );
    }
  });

  it("still prints the largest safe integer exactly", () => {
    expect(minorToInput(Number.MAX_SAFE_INTEGER, "AED")).toBe("90071992547409.91");
    expect(minorToInput(-Number.MAX_SAFE_INTEGER, "AED")).toBe("-90071992547409.91");
    expect(minorToInput(0, "KWD")).toBe("0.000");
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

  it("refuses a running total that passes the safe integer range, in either direction", () => {
    const big = money(Number.MAX_SAFE_INTEGER, "AED");
    expect(() => sumByCurrency([big, money(1, "AED")])).toThrow(RangeError);
    expect(() => sumByCurrency([big, money(1, "AED")])).toThrow(
      /AED total passes the largest safe integer/,
    );
    expect(() => sumByCurrency([money(-Number.MAX_SAFE_INTEGER, "AED"), money(-1, "AED")])).toThrow(
      RangeError,
    );
    expect(() => sumByCurrency([big, big])).toThrow(RangeError);
  });

  it("allows the largest safe total, and a total that comes back inside the range", () => {
    expect(sumByCurrency([money(Number.MAX_SAFE_INTEGER - 1, "AED"), money(1, "AED")])).toEqual([
      money(Number.MAX_SAFE_INTEGER, "AED"),
    ]);
    expect(sumByCurrency([big(), money(-5, "AED"), money(3, "AED")])).toEqual([
      money(Number.MAX_SAFE_INTEGER - 2, "AED"),
    ]);
    function big() {
      return money(Number.MAX_SAFE_INTEGER, "AED");
    }
  });

  it("keeps each currency's total apart: a large one in another currency is not a problem", () => {
    expect(
      sumByCurrency([money(Number.MAX_SAFE_INTEGER, "AED"), money(Number.MAX_SAFE_INTEGER, "BHD")]),
    ).toEqual([money(Number.MAX_SAFE_INTEGER, "AED"), money(Number.MAX_SAFE_INTEGER, "BHD")]);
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
