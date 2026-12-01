import { describe, expect, it } from "vitest";

import {
  cancelNoticeBlocker,
  methodBlocker,
  refundCancelPolicyFrom,
  refundWindowBlocker,
} from "../functions/refund-cancel-rules.function";

const e = (key: string, value: unknown) => ({ key, value });

describe("refundCancelPolicyFrom", () => {
  it("defaults to today's behaviour", () => {
    expect(refundCancelPolicyFrom([])).toMatchObject({
      refundWindowDays: 0,
      cancelNoticeDays: 0,
      cancelEffective: "periodEnd",
      upgradeEffective: "nextPeriod",
    });
    expect(refundCancelPolicyFrom([]).methods).toHaveLength(7);
    expect(
      refundCancelPolicyFrom([e("memberships.upgrade.effective", "immediate")]).upgradeEffective,
    ).toBe("immediate");
  });
  it("reads values, ignores junk, never ends with no method", () => {
    const p = refundCancelPolicyFrom([
      e("refunds.requestWindowDays", 14),
      e("memberships.cancel.noticeDays", -3),
      e("memberships.cancel.effective", "immediate"),
      e("payments.methods", ["cash", "cheque"]),
    ]);
    expect(p).toMatchObject({
      refundWindowDays: 14,
      cancelNoticeDays: 0,
      cancelEffective: "immediate",
    });
    expect(p.methods).toEqual(["cash"]);
    expect(refundCancelPolicyFrom([e("payments.methods", [])]).methods).toHaveLength(7);
  });
});

describe("blockers", () => {
  it("refund window", () => {
    expect(refundWindowBlocker(0, "2026-01-01", "2026-12-01")).toBeNull();
    expect(refundWindowBlocker(14, "2026-10-01", "2026-10-15")).toBeNull();
    expect(refundWindowBlocker(14, "2026-10-01", "2026-10-16")).toMatch(/14 days/);
  });
  it("cancel notice", () => {
    expect(cancelNoticeBlocker(0, "2026-10-22", "2026-10-21")).toBeNull();
    expect(cancelNoticeBlocker(7, "2026-10-28", "2026-10-21")).toBeNull();
    expect(cancelNoticeBlocker(7, "2026-10-27", "2026-10-21")).toMatch(/7 days/);
  });
  it("methods", () => {
    const p = refundCancelPolicyFrom([e("payments.methods", ["applePay"])]);
    expect(methodBlocker(p, "card", "applePay")).toBeNull();
    expect(methodBlocker(p, "cash")).not.toBeNull();
  });
});
