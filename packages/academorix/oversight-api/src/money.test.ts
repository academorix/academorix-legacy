import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { toMinorUnits } from "./index";

describe("an amount typed in major units", () => {
  it("becomes whole minor units with the currency's own digits", () => {
    expect(toMinorUnits(12.5, "AED")).toBe(1250);
    expect(toMinorUnits(100, "AED")).toBe(10_000);
    expect(toMinorUnits(0, "AED")).toBe(0);
    expect(toMinorUnits(12.5, "BHD")).toBe(12_500);
    expect(toMinorUnits(0.001, "KWD")).toBe(1);
  });

  it("is never a float", () => {
    for (const [major, currency] of [
      [1.005, "AED"],
      [0.07, "AED"],
      [4.35, "AED"],
      [19.99, "AED"],
      [8.2, "BHD"],
    ] as const)
      expect(Number.isInteger(toMinorUnits(major, currency))).toBe(true);
    expect(toMinorUnits(4.35, "AED")).toBe(435);
    expect(toMinorUnits(19.99, "AED")).toBe(1999);
  });

  it("cuts a typed amount at the currency's digits", () => {
    expect(toMinorUnits(1.234, "AED")).toBe(123);
    expect(toMinorUnits(1.236, "AED")).toBe(124);
  });

  it("is 0 for what is not a number, and the server says what is missing", () => {
    expect(toMinorUnits(Number.NaN, "AED")).toBe(0);
    expect(toMinorUnits(Number.POSITIVE_INFINITY, "AED")).toBe(0);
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
    new URL("./", import.meta.url).pathname,
    new URL("../../../../apps/oversight/src/", import.meta.url).pathname,
  ];

  it("has no currency style, no Intl.NumberFormat and no minor-units division in the package or the app", () => {
    const offenders: string[] = [];
    for (const file of roots.flatMap(files)) {
      const text = readFileSync(file, "utf8");
      if (/style:\s*["']currency["']|Intl\.NumberFormat|Minor\)?\s*\/\s*(100|10 \*\*)/.test(text))
        offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
