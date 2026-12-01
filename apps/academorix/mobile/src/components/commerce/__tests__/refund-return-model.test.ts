import { describe, expect, it } from "vitest";

import { minorToInput } from "../amount";
import { defaultReturnLineId, initialRefundAmountText } from "../refund-return-model";

describe("initialRefundAmountText", () => {
  it("fills the whole refundable amount once the order loads", () => {
    expect(
      initialRefundAmountText(null, { refundable: { amountMinor: 12_550 }, currency: "AED" }),
    ).toBe(minorToInput(12_550, "AED"));
    expect(
      initialRefundAmountText(null, { refundable: { amountMinor: 12_550 }, currency: "AED" }),
    ).toBe("125.50");
  });
  it("waits while the order is not loaded", () => {
    expect(initialRefundAmountText(null, undefined)).toBeNull();
  });
  it("never overwrites text the person is typing, not even an empty field", () => {
    const o = { refundable: { amountMinor: 5_000 }, currency: "AED" };
    expect(initialRefundAmountText("40", o)).toBeNull();
    expect(initialRefundAmountText("", o)).toBeNull();
  });
  it("a zero refundable still starts the field (the problem line explains it)", () => {
    expect(initialRefundAmountText(null, { refundable: { amountMinor: 0 }, currency: "AED" })).toBe(
      minorToInput(0, "AED"),
    );
  });
});

describe("defaultReturnLineId", () => {
  const lines = [{ id: "l1" }, { id: "l2" }];
  it("picks the first returnable line while none is chosen", () => {
    expect(defaultReturnLineId(null, lines)).toBe("l1");
  });
  it("keeps a chosen line", () => {
    expect(defaultReturnLineId("l2", lines)).toBeNull();
  });
  it("does nothing when nothing is returnable", () => {
    expect(defaultReturnLineId(null, [])).toBeNull();
  });
});
