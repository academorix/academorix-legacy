import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { toMinorUnits } from "../../index";
import { formatMinor } from "../money";

describe("an amount in minor units shown as text", () => {
  const plain = (text: string) => text.replace(/[  ]/g, " ");

  it("keeps three decimals for a three-decimal currency (KWD, BHD, OMR, JOD)", () => {
    expect(plain(formatMinor(1_234_567, "KWD"))).toBe("KWD 1,234.567");
    expect(plain(formatMinor(12_500, "BHD"))).toBe("BHD 12.500");
    expect(plain(formatMinor(1, "KWD"))).toBe("KWD 0.001");
    expect(plain(formatMinor(5_000_000, "JOD"))).toBe("JOD 5,000.000");
  });

  it("keeps two decimals for the others, and never divides by 100 for a three-decimal one", () => {
    expect(formatMinor(1250, "USD")).toBe("$12.50");
    expect(formatMinor(120_000_000, "USD")).toBe("$1,200,000.00");
    // A KWD amount read as two decimals would be ten times too large.
    expect(formatMinor(12_345, "KWD")).not.toContain("123.45");
  });

  it("refuses an amount that is not whole minor units", () => {
    expect(() => formatMinor(12.5, "USD")).toThrow();
  });
});

describe("an amount typed in major units", () => {
  it("becomes whole minor units with the currency's own digits", () => {
    expect(toMinorUnits(12.5, "USD")).toBe(1250);
    expect(toMinorUnits(100, "USD")).toBe(10_000);
    expect(toMinorUnits(0, "USD")).toBe(0);
    expect(toMinorUnits(12.5, "BHD")).toBe(12_500);
    expect(toMinorUnits(0.001, "KWD")).toBe(1);
  });

  it("is never a float", () => {
    for (const [major, currency] of [
      [1.005, "USD"],
      [0.07, "USD"],
      [4.35, "USD"],
      [19.99, "USD"],
      [8.2, "BHD"],
    ] as const)
      expect(Number.isInteger(toMinorUnits(major, currency))).toBe(true);
    expect(toMinorUnits(4.35, "USD")).toBe(435);
    expect(toMinorUnits(19.99, "USD")).toBe(1999);
  });

  it("cuts a typed amount at the currency's digits", () => {
    expect(toMinorUnits(1.234, "USD")).toBe(123);
    expect(toMinorUnits(1.236, "USD")).toBe(124);
  });

  it("is 0 for what is not a number, and the server says what is missing", () => {
    expect(toMinorUnits(Number.NaN, "USD")).toBe(0);
    expect(toMinorUnits(Number.POSITIVE_INFINITY, "USD")).toBe(0);
  });
});

describe("nothing formats money by hand", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return files(path);
      return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
    });
  const roots = [
    new URL("../../", import.meta.url).pathname,
    new URL("../../../../../../apps/oversight/oversight/src/", import.meta.url).pathname,
  ];

  it("has no currency style, no Intl.NumberFormat and no minor-units division in the package or the app", () => {
    const offenders: string[] = [];
    for (const file of roots.flatMap(files)) {
      const text = readFileSync(file, "utf8");
      if (/style:\s*["']currency["']|Intl\.NumberFormat|minor\)?\s*\/\s*(100|10 \*\*)/i.test(text))
        offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
