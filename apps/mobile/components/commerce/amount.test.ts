import { describe, expect, it } from "vitest";

import { halfOf, minorToInput, parseMinor } from "./amount";

describe("parseMinor (the shared reading)", () => {
  it("reads plain amounts in the currency's own digits", () => {
    expect(parseMinor("12.50", "AED")).toBe(1250);
    expect(parseMinor("12,5", "AED")).toBe(1250);
    expect(parseMinor("1.250", "KWD")).toBe(1250);
    expect(parseMinor("1250", "AED")).toBe(125000);
  });

  it("reads 1,500 as 1500.00 for a two-decimal currency and refuses it for a three-decimal one", () => {
    expect(parseMinor("1,500", "AED")).toBe(150000);
    expect(parseMinor("1,250.50", "AED")).toBe(125050);
    expect(parseMinor("1,500", "BHD")).toBeNull();
    expect(parseMinor("1,500.000", "BHD")).toBe(1500000);
  });

  it("refuses what the phone's old copy let through", () => {
    expect(parseMinor("1,5,0", "AED")).toBeNull();
    expect(parseMinor("1.005", "AED")).toBeNull();
    expect(parseMinor("", "AED")).toBeNull();
    expect(parseMinor("abc", "AED")).toBeNull();
    expect(parseMinor("-5", "AED")).toBeNull();
  });
});

describe("minorToInput and halfOf", () => {
  it("prints an amount for an input field and halves it down", () => {
    expect(minorToInput(1250, "AED")).toBe("12.50");
    expect(minorToInput(1250, "KWD")).toBe("1.250");
    expect(halfOf(1251)).toBe(625);
    expect(halfOf(1)).toBe(0);
  });
});
