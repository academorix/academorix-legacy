import { describe, expect, it } from "vitest";

import { lateFeeMinor, policyFrom, type LateFeePolicy } from "../functions/late-fee-rules.function";

const fixed: LateFeePolicy = { mode: "fixed", amountMinor: 2500, percentBps: 0, graceDays: 7 };
const pct: LateFeePolicy = { mode: "percent", amountMinor: 0, percentBps: 250, graceDays: 3 };

describe("lateFeeMinor", () => {
  it("charges nothing when off, settled, or inside the grace period", () => {
    expect(lateFeeMinor({ ...fixed, mode: "off" }, "2026-10-01", 10000, "2026-12-01")).toBe(0);
    expect(lateFeeMinor(fixed, "2026-10-01", 0, "2026-12-01")).toBe(0);
    expect(lateFeeMinor(fixed, "2026-10-01", 10000, "2026-10-08")).toBe(0); // last grace day
  });
  it("charges the fixed amount the day after grace", () => {
    expect(lateFeeMinor(fixed, "2026-10-01", 10000, "2026-10-09")).toBe(2500);
  });
  it("charges a percentage of what is still due, rounded to minor units", () => {
    expect(lateFeeMinor(pct, "2026-10-01", 10001, "2026-10-05")).toBe(250); // 250.025
    expect(lateFeeMinor({ ...pct, percentBps: 0 }, "2026-10-01", 10000, "2026-10-05")).toBe(0);
  });
});

describe("policyFrom", () => {
  it("reads the Registry entries and defaults the rest", () => {
    const e = (k: string, value: unknown) => ({
      key: `invoicing.lateFee.${k}`,
      value,
      source: "tenant",
      sourceRef: null,
    });
    expect(policyFrom([e("mode", "percent"), e("percentBps", 100)])).toEqual({
      mode: "percent",
      amountMinor: 0,
      percentBps: 100,
      graceDays: 7,
    });
    expect(policyFrom([]).mode).toBe("off");
  });
});
