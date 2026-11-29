import { describe, expect, it } from "vitest";

import { amountToMinor, parseOpeningBalances } from "../opening-balances";

const TODAY = "2026-10-17";

describe("amountToMinor", () => {
  it("scales by the currency exponent and keeps the sign", () => {
    expect(amountToMinor("250", "AED")).toBe(25_000);
    expect(amountToMinor("-75.5", "AED")).toBe(-7_550);
    expect(amountToMinor("1.234", "BHD")).toBe(1_234);
  });
  it("refuses more decimals than the currency has, and junk", () => {
    expect(amountToMinor("1.234", "AED")).toBeNull();
    expect(amountToMinor("AED 10", "AED")).toBeNull();
    expect(amountToMinor("1,000", "AED")).toBeNull();
  });
});

describe("parseOpeningBalances", () => {
  it("reads valid rows and normalises display ids", () => {
    const f = parseOpeningBalances(
      "Athlete,Amount,Due On,Note,Old system id\r\nath-000012,250,2026-11-01,Term 1,77\nATH-000013,-40.25,,,",
      TODAY,
    );
    expect(f.fileErrors).toEqual([]);
    expect(f.ignoredColumns).toEqual(["Old system id"]);
    expect(f.rows.map((r) => [r.athleteRef, r.amount, r.dueOn, r.note, r.errors])).toEqual([
      ["ATH-000012", "250", "2026-11-01", "Term 1", []],
      ["ATH-000013", "-40.25", null, null, []],
    ]);
  });

  it("flags bad rows without failing the file", () => {
    const f = parseOpeningBalances(
      "athlete,amount,due_on\nnobody,10,\nATH-1,0,\nATH-1,abc,2020-01-01\nATH-2,5,17/10/2026",
      TODAY,
    );
    expect(f.rows.map((r) => r.errors.map((e) => e.code))).toEqual([
      ["import.athlete"],
      ["import.zero"],
      ["import.duplicate", "import.amount", "import.dueOn"],
      ["import.dueOn"],
    ]);
  });

  it("fails the file when a required column is missing or it is empty", () => {
    expect(parseOpeningBalances("athlete,note\nATH-1,x", TODAY).fileErrors).toEqual([
      "Missing column: amount",
    ]);
    expect(parseOpeningBalances("", TODAY).fileErrors).toEqual(["The file is empty"]);
    expect(parseOpeningBalances("athlete,amount\n", TODAY).fileErrors).toEqual([
      "The file has no rows",
    ]);
  });
});
