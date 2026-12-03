/**
 * @file step-up-policy.test.ts
 * @description The "Confirm it's you" policy rule (ACA-3565): always-asked acts, the academy's own
 * rows, the refund threshold, fail-closed reads, the value check the settings definition uses and
 * which kind of change a confirmation belongs to (each kind its own window), and the acts only a
 * member's own session may do whatever the flag says (ACA-3978).
 */
import { describe, expect, it } from "vitest";

import {
  DEFAULT_STEP_UP_POLICY,
  STEP_UP_ALWAYS_ACTIONS,
  STEP_UP_EVERY_TIME_MINUTES,
  STEP_UP_SESSION_ONLY_ACTIONS,
  isStepUpAction,
  isStepUpPolicy,
  isStepUpSessionOnlyAction,
  parseStepUpPolicy,
  stepUpClaimDecision,
  stepUpDemand,
  stepUpFactorOf,
  stepUpPolicyChanges,
  stepUpPolicyEnforced,
  stepUpPolicyProblem,
  stepUpSingleUse,
  type StepUpPolicy,
} from "../step-up-policy";

const withRow = (patch: Partial<StepUpPolicy>): StepUpPolicy => ({
  ...DEFAULT_STEP_UP_POLICY,
  ...patch,
});

describe("stepUpDemand: always asked", () => {
  it("asks a strong factor for every always-asked act, whatever the academy's rows", () => {
    for (const action of STEP_UP_ALWAYS_ACTIONS) {
      const d = stepUpDemand(action, { policy: null });
      expect(d?.factor).toBe("strong");
      expect(stepUpDemand(action, { policy: DEFAULT_STEP_UP_POLICY })).toEqual(d);
    }
  });

  it("every time means the confirmation the prompt just made", () => {
    expect(stepUpDemand("payoutBank", { policy: null })?.windowMinutes).toBe(
      STEP_UP_EVERY_TIME_MINUTES,
    );
    expect(stepUpDemand("closeAcademy", { policy: null })?.windowMinutes).toBe(2);
    expect(stepUpDemand("ownershipTransfer", { policy: null })?.windowMinutes).toBe(2);
    expect(stepUpDemand("payrollBankFile", { policy: null })?.windowMinutes).toBe(10);
    expect(stepUpDemand("appInstall", { policy: null })?.windowMinutes).toBe(10);
    expect(stepUpDemand("apiAccess", { policy: null })?.windowMinutes).toBe(10);
    expect(stepUpDemand("privilegedRole", { policy: null })?.windowMinutes).toBe(10);
  });

  it("giving admin-level reach is always asked, whatever the role row says (CTO 3 Dec)", () => {
    expect(STEP_UP_ALWAYS_ACTIONS).toContain("privilegedRole");
    const rowOff = withRow({ roleChange: { on: false, minutes: 30 } });
    const rowOn = withRow({ roleChange: { on: true, minutes: 30 } });
    for (const policy of [rowOff, rowOn, null])
      expect(stepUpDemand("privilegedRole", { policy })).toEqual({
        factor: "strong",
        windowMinutes: 10,
      });
    // The row itself still decides a plain role change.
    expect(stepUpDemand("roleChange", { policy: rowOff })).toBeNull();
    expect(stepUpDemand("roleChange", { policy: rowOn })?.windowMinutes).toBe(30);
    expect(stepUpSingleUse("privilegedRole")).toBe(false);
    expect(isStepUpAction("privilegedRole")).toBe(true);
  });
});

describe("stepUpDemand: the academy's rows", () => {
  it("goes through as today while a row is off", () => {
    for (const a of ["teamDelete", "messageAllFamilies", "roleChange", "refunds"] as const)
      expect(stepUpDemand(a, { policy: DEFAULT_STEP_UP_POLICY, amountMinor: 10 ** 9 })).toBeNull();
  });

  it("asks with the row's window and factor once it is on", () => {
    const p = withRow({
      teamDelete: { on: true, minutes: 30 },
      roleChange: { on: true, minutes: 5 },
    });
    expect(stepUpDemand("teamDelete", { policy: p })).toEqual({
      factor: "standard",
      windowMinutes: 30,
    });
    expect(stepUpDemand("roleChange", { policy: p })).toEqual({
      factor: "strong",
      windowMinutes: 5,
    });
  });

  it("asks for a refund only above the amount", () => {
    const p = withRow({ refunds: { on: true, minutes: 10, amountMinor: 100_000 } });
    expect(stepUpDemand("refunds", { policy: p, amountMinor: 99_999 })).toBeNull();
    expect(stepUpDemand("refunds", { policy: p, amountMinor: 100_000 })).toBeNull();
    expect(stepUpDemand("refunds", { policy: p, amountMinor: 145_000 })).toEqual({
      factor: "strong",
      windowMinutes: 10,
    });
  });

  it("asks for a refund whose amount isn't known yet (a full refund)", () => {
    const p = withRow({ refunds: { on: true, minutes: 10, amountMinor: 100_000 } });
    expect(stepUpDemand("refunds", { policy: p, amountMinor: null })?.factor).toBe("strong");
    expect(stepUpDemand("refunds", { policy: p })?.factor).toBe("strong");
  });

  it("asks every optional act while the rows can't be read (fail closed)", () => {
    expect(stepUpDemand("teamDelete", { policy: null })).toEqual({
      factor: "standard",
      windowMinutes: 5,
    });
    expect(stepUpDemand("refunds", { policy: null, amountMinor: 1 })?.factor).toBe("strong");
  });
});

describe("stepUpPolicyEnforced", () => {
  it("follows a stored answer and asks when the flag can't be read", () => {
    expect(stepUpPolicyEnforced({ on: true, source: "store" })).toBe(true);
    expect(stepUpPolicyEnforced({ on: false, source: "store" })).toBe(false);
    expect(stepUpPolicyEnforced({ on: false, source: "defaults" })).toBe(true);
    expect(stepUpPolicyEnforced(null)).toBe(true);
  });
});

describe("stepUpPolicyProblem / parseStepUpPolicy", () => {
  it("accepts the default and a full policy", () => {
    expect(stepUpPolicyProblem(DEFAULT_STEP_UP_POLICY)).toBeNull();
    expect(parseStepUpPolicy(DEFAULT_STEP_UP_POLICY)).toEqual(DEFAULT_STEP_UP_POLICY);
  });

  it("refuses a missing row, an unknown row or field, a window off the list and a bad amount", () => {
    const { roleChange: _r, ...missing } = DEFAULT_STEP_UP_POLICY;
    expect(stepUpPolicyProblem(missing)).toMatch(/roleChange/);
    expect(stepUpPolicyProblem({ ...DEFAULT_STEP_UP_POLICY, payoutBank: { on: false } })).toMatch(
      /unknown row/,
    );
    // Raw stored values: what a settings row may hold, not what the type allows.
    const raw = (row: string, value: Record<string, unknown>): Record<string, unknown> => ({
      ...DEFAULT_STEP_UP_POLICY,
      [row]: value,
    });
    expect(stepUpPolicyProblem(raw("teamDelete", { on: true, minutes: 7 }))).toMatch(/5, 10 or 30/);
    expect(
      stepUpPolicyProblem(raw("teamDelete", { on: true, minutes: 5, amountMinor: 1 })),
    ).toMatch(/not allowed/);
    expect(isStepUpPolicy(raw("teamDelete", { on: "yes", minutes: 5 }))).toBe(false);
    expect(isStepUpPolicy(DEFAULT_STEP_UP_POLICY)).toBe(true);
    expect(
      stepUpPolicyProblem(withRow({ refunds: { on: true, minutes: 5, amountMinor: 1.5 } })),
    ).toMatch(/minor units/);
    expect(
      stepUpPolicyProblem(withRow({ refunds: { on: true, minutes: 5, amountMinor: -1 } })),
    ).toMatch(/minor units/);
    expect(parseStepUpPolicy("on")).toBeNull();
  });
});

describe("stepUpPolicyChanges", () => {
  it("names the rows that changed", () => {
    const after = withRow({
      teamDelete: { on: true, minutes: 10 },
      refunds: { on: false, minutes: 10, amountMinor: 50_000 },
    });
    expect(stepUpPolicyChanges(DEFAULT_STEP_UP_POLICY, after)).toEqual(["refunds", "teamDelete"]);
    expect(stepUpPolicyChanges(after, after)).toEqual([]);
  });
});

describe("stepUpClaimDecision: each kind of change has its own window", () => {
  it("binds an unused confirmation to the first kind of change that uses it", () => {
    expect(stepUpClaimDecision(null, "teamDelete")).toBe("claim");
    expect(stepUpClaimDecision(null, "payoutBank")).toBe("claim");
  });

  it("lets the same kind through again, and asks for any other kind", () => {
    const used = { act: "refunds" as const, single: false };
    expect(stepUpClaimDecision(used, "refunds")).toBe("reuse");
    // Board: "Deleting a team in that time would still ask".
    expect(stepUpClaimDecision(used, "teamDelete")).toBe("refuse");
    expect(stepUpClaimDecision(used, "payrollBankFile")).toBe("refuse");
  });

  it("every time: needs a confirmation nothing has used, and spends it", () => {
    expect(stepUpClaimDecision({ act: "payoutBank", single: true }, "payoutBank")).toBe("refuse");
    expect(stepUpClaimDecision({ act: "roleChange", single: false }, "closeAcademy")).toBe(
      "refuse",
    );
    expect(stepUpSingleUse("payoutBank")).toBe(true);
    expect(stepUpSingleUse("closeAcademy")).toBe(true);
    expect(stepUpSingleUse("ownershipTransfer")).toBe(true);
    expect(stepUpSingleUse("payrollBankFile")).toBe(false);
    expect(stepUpSingleUse("refunds")).toBe(false);
  });

  it("knows the acts and their factor", () => {
    expect(isStepUpAction("teamDelete")).toBe(true);
    expect(isStepUpAction("deleteEverything")).toBe(false);
    expect(isStepUpAction(3)).toBe(false);
    expect(stepUpFactorOf("appInstall")).toBe("strong");
    expect(stepUpFactorOf("teamDelete")).toBe("standard");
    expect(stepUpFactorOf("refunds")).toBe("strong");
  });
});

describe("session-only acts (ACA-3978)", () => {
  it("are payout (onboarding and the OAuth link) and the payroll bank file, nothing else", () => {
    expect([...STEP_UP_SESSION_ONLY_ACTIONS]).toEqual(["payoutBank", "payrollBankFile"]);
    for (const action of STEP_UP_SESSION_ONLY_ACTIONS)
      expect((STEP_UP_ALWAYS_ACTIONS as readonly string[]).includes(action)).toBe(true);
    expect(isStepUpSessionOnlyAction("payoutBank")).toBe(true);
    expect(isStepUpSessionOnlyAction("payrollBankFile")).toBe(true);
    for (const other of [
      "closeAcademy",
      "ownershipTransfer",
      "appInstall",
      "privilegedRole",
      "refunds",
    ] as const)
      expect(isStepUpSessionOnlyAction(other)).toBe(false);
  });
});
