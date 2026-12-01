import { describe, expect, it } from "vitest";

import { reasonRule, validOperatorReason } from "../operator-authority";

/*
 * The operator's typed reason (CN-33a): the rule is the platform settings `ops.reason.minLength`
 * and `.maxLength`, bounded so the shortest reason can only be raised from 10.
 */

describe("reasonRule", () => {
  it("is 10 to 500 until a setting says otherwise", () => {
    expect(reasonRule()).toEqual({ min: 10, max: 500 });
    expect(reasonRule(undefined, undefined)).toEqual({ min: 10, max: 500 });
  });

  it("takes a raised minimum and an extended maximum inside the bounds", () => {
    expect(reasonRule(20, 1000)).toEqual({ min: 20, max: 1000 });
    expect(reasonRule(100, 100)).toEqual({ min: 100, max: 100 });
    expect(reasonRule(10, 2000)).toEqual({ min: 10, max: 2000 });
  });

  it("never lowers the minimum below 10, and ignores anything out of bounds or not an integer", () => {
    expect(reasonRule(3, 500)).toEqual({ min: 10, max: 500 });
    expect(reasonRule(101, 500)).toEqual({ min: 10, max: 500 });
    expect(reasonRule(10, 99)).toEqual({ min: 10, max: 500 });
    expect(reasonRule(10, 2001)).toEqual({ min: 10, max: 500 });
    expect(reasonRule("20", 12.5)).toEqual({ min: 10, max: 500 });
    expect(reasonRule(null, null)).toEqual({ min: 10, max: 500 });
  });

  it("keeps the minimum no higher than the maximum (the bounds guarantee it)", () => {
    for (const min of [10, 55, 100])
      for (const max of [100, 500, 2000])
        expect(reasonRule(min, max).min).toBeLessThanOrEqual(reasonRule(min, max).max);
  });
});

describe("validOperatorReason", () => {
  it("trims and keeps a reason inside the default rule", () => {
    expect(validOperatorReason("  Customer asked for the change  ")).toBe(
      "Customer asked for the change",
    );
  });

  it("refuses a reason outside the rule, with the live numbers in the message", () => {
    const rule = reasonRule(20, 300);
    expect(() => validOperatorReason("fifteen chars..", rule)).toThrow(/20–300/);
    expect(() => validOperatorReason("x".repeat(301), rule)).toThrow(/20–300/);
    expect(validOperatorReason("x".repeat(20), rule)).toHaveLength(20);
    expect(() => validOperatorReason(null)).toThrow(/10–500/);
  });
});
