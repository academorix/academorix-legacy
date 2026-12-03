/**
 * @file refund-approval-step-up.test.ts
 * @description ACA-3565 (f3 review), pure: approving a refund a family asked for is the refund act
 * ("Confirm it's you" above the academy's amount), checked against the batch's largest; a refund
 * staff asked for was confirmed by its requester and asks nothing more here.
 */
import { DEFAULT_STEP_UP_POLICY, stepUpDemand } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { refundApprovalStepUpAmount } from "../functions/refund-approval-step-up.function";

const family = (amountMinor: number) => ({ requestedBy: "family", amountMinor });
const staff = (amountMinor: number) => ({ requestedBy: "staff", amountMinor });

describe("refundApprovalStepUpAmount", () => {
  it("asks nothing for staff refunds (their requester confirmed) or an empty batch", () => {
    expect(refundApprovalStepUpAmount([])).toBeNull();
    expect(refundApprovalStepUpAmount([staff(5_000_000)])).toBeNull();
    expect(refundApprovalStepUpAmount([{ requestedBy: "provider", amountMinor: 9 }])).toBeNull();
  });

  it("checks a family's refunds against the largest of the batch", () => {
    expect(refundApprovalStepUpAmount([family(20_000)])).toEqual({ amountMinor: 20_000 });
    expect(refundApprovalStepUpAmount([family(20_000), staff(9_000_000), family(150_000)])).toEqual(
      { amountMinor: 150_000 },
    );
  });

  it("fails closed: an unknown requester counts as a family, a broken amount asks", () => {
    expect(refundApprovalStepUpAmount([{ requestedBy: "", amountMinor: 10 }])).toEqual({
      amountMinor: 10,
    });
    expect(refundApprovalStepUpAmount([family(Number.NaN)])).toEqual({ amountMinor: null });
  });

  it("above the academy's amount the refunds row asks; at or below it, nothing", () => {
    const policy = {
      ...DEFAULT_STEP_UP_POLICY,
      refunds: { on: true, minutes: 10 as const, amountMinor: 100_000 },
    };
    const demandFor = (rows: ReturnType<typeof family>[]) => {
      const ask = refundApprovalStepUpAmount(rows);
      return ask ? stepUpDemand("refunds", { policy, amountMinor: ask.amountMinor }) : null;
    };
    expect(demandFor([family(150_000)])).toEqual({ factor: "strong", windowMinutes: 10 });
    expect(demandFor([family(100_000)])).toBeNull();
    expect(demandFor([family(50_000), family(150_000)])).not.toBeNull();
    expect(demandFor([staff(150_000)])).toBeNull();
  });
});
