import { describe, expect, it } from "vitest";

import { salesPolicyFrom } from "./tax-policy-rules";

const e = (key: string, value: unknown) => ({ key, value });

describe("salesPolicyFrom", () => {
  it("falls back to today's behaviour", () => {
    expect(salesPolicyFrom([])).toEqual({ entry: "net", rounding: "line", cashRoundingMinor: 0 });
  });
  it("reads the Registry values and ignores a bad cash step", () => {
    expect(
      salesPolicyFrom([
        e("tax.priceEntry", "gross"),
        e("tax.rounding", "document"),
        e("payments.cash.roundingMinor", 25),
      ]),
    ).toEqual({ entry: "gross", rounding: "document", cashRoundingMinor: 25 });
    expect(salesPolicyFrom([e("payments.cash.roundingMinor", 2.5)]).cashRoundingMinor).toBe(0);
  });
});
