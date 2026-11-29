import { describe, expect, it } from "vitest";

import { minorUnitsText, parseMinorUnits } from "../billing";

describe("parseMinorUnits (FS-4: integer arithmetic only)", () => {
  it("reads whole and decimal amounts in the currency's own decimals", () => {
    expect(parseMinorUnits("449", "AED")).toBe(44900);
    expect(parseMinorUnits("449.5", "AED")).toBe(44950);
    expect(parseMinorUnits(" 1.05 ", "AED")).toBe(105);
    expect(parseMinorUnits("1.005", "KWD")).toBe(1005);
  });
  it("never rounds a float a unit short", () => {
    // 1.005 * 100 is 100.49999… in floating point.
    expect(parseMinorUnits("1.01", "AED")).toBe(101);
    expect(parseMinorUnits("0.29", "AED")).toBe(29);
  });
  it("refuses more decimals than the currency has, signs and words", () => {
    expect(parseMinorUnits("1.005", "AED")).toBeNull();
    expect(parseMinorUnits("-1", "AED")).toBeNull();
    expect(parseMinorUnits("abc", "AED")).toBeNull();
    expect(parseMinorUnits("", "AED")).toBeNull();
  });
});

describe("minorUnitsText", () => {
  it("writes the currency's decimals without a float", () => {
    expect(minorUnitsText(44900, "AED")).toBe("449.00");
    expect(minorUnitsText(5, "AED")).toBe("0.05");
    expect(minorUnitsText(1005, "KWD")).toBe("1.005");
  });
});
