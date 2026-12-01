import { describe, expect, it } from "vitest";

import { PHONE, isEmail, isPhone } from "../patterns";

describe("isEmail", () => {
  it("accepts an address and ignores surrounding space", () => {
    expect(isEmail("layla@example.com")).toBe(true);
    expect(isEmail("  layla.h@mail.example.ae ")).toBe(true);
  });

  it("refuses what is not one", () => {
    for (const bad of ["", "layla", "layla@", "@example.com", "layla@example", "a b@example.com"]) {
      expect(isEmail(bad)).toBe(false);
    }
  });
});

describe("isPhone", () => {
  it("accepts the shapes the registration forms accept", () => {
    expect(isPhone("+971 50 123 4567")).toBe(true);
    expect(isPhone("(04) 123-4567")).toBe(true);
    expect(isPhone("  0501234567 ")).toBe(true);
  });

  it("refuses letters, too short and too long", () => {
    expect(isPhone("")).toBe(false);
    expect(isPhone("123456")).toBe(false);
    expect(isPhone("call me")).toBe(false);
    expect(isPhone("1".repeat(21))).toBe(false);
  });

  it("is the domain's pattern, re-exported", () => {
    expect(PHONE.test("+971501234567")).toBe(true);
  });
});
