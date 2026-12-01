import { describe, expect, it } from "vitest";

import {
  FACTOR_RESET_APPROVER_CAPABILITIES,
  FACTOR_RESET_OPEN_MS,
  factorResetAskVerdict,
  factorResetDecisionVerdict,
  factorResetStatusNow,
  factorResetStatusOf,
  mayDecideFactorReset,
} from "../actions/operator-factor-reset-rule";

/* ACA-2707 wave 0: "Reset second step" on the roster takes two operators, as pure rules. */

const now = Date.parse("2026-11-29T09:00:00Z");

const ask = {
  askerId: "usr_asker",
  targetId: "usr_target",
  askerHasRoster: true,
  askerFactorFresh: true,
  targetOnRoster: true,
};

const decide = {
  decision: "approve" as const,
  status: "pending" as const,
  requestedBy: "usr_asker",
  targetId: "usr_target",
  deciderId: "usr_second",
  deciderCapabilities: ["roster"],
  deciderFactorFresh: true,
  targetOnRoster: true,
  expiresAt: new Date(now + 60_000),
  now,
};

describe("asking for a reset", () => {
  it("an operator holding roster with a fresh factor asks for someone else on the roster", () => {
    expect(factorResetAskVerdict(ask)).toEqual({ ok: true });
  });

  it("refuses without roster, without a fresh factor, for oneself, or for someone off the roster", () => {
    expect(factorResetAskVerdict({ ...ask, askerHasRoster: false })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(factorResetAskVerdict({ ...ask, askerFactorFresh: false })).toEqual({
      ok: false,
      refusal: "stale_factor",
    });
    expect(factorResetAskVerdict({ ...ask, targetId: ask.askerId })).toEqual({
      ok: false,
      refusal: "self",
    });
    expect(factorResetAskVerdict({ ...ask, targetOnRoster: false })).toEqual({
      ok: false,
      refusal: "not_operator",
    });
  });

  it("tells someone who may not ask nothing about the target", () => {
    expect(
      factorResetAskVerdict({
        ...ask,
        askerHasRoster: false,
        askerFactorFresh: false,
        targetOnRoster: false,
      }),
    ).toEqual({ ok: false, refusal: "not_allowed" });
  });
});

describe("who may approve or decline", () => {
  it("a second operator holding roster or platform_config, with a fresh factor", () => {
    expect([...FACTOR_RESET_APPROVER_CAPABILITIES]).toEqual(["roster", "platform_config"]);
    expect(factorResetDecisionVerdict(decide)).toEqual({ ok: true });
    expect(
      factorResetDecisionVerdict({ ...decide, deciderCapabilities: ["platform_config"] }),
    ).toEqual({ ok: true });
    expect(factorResetDecisionVerdict({ ...decide, decision: "decline" })).toEqual({ ok: true });
    expect(mayDecideFactorReset(["support", "billing", "releases"])).toBe(false);
  });

  it("refuses an operator without roster or platform_config", () => {
    expect(
      factorResetDecisionVerdict({ ...decide, deciderCapabilities: ["support", "billing"] }),
    ).toEqual({ ok: false, refusal: "not_allowed" });
    expect(factorResetDecisionVerdict({ ...decide, deciderCapabilities: [] })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
  });

  it("refuses a decider whose own second factor is not fresh", () => {
    expect(factorResetDecisionVerdict({ ...decide, deciderFactorFresh: false })).toEqual({
      ok: false,
      refusal: "stale_factor",
    });
  });

  it("refuses a single approver: the asker can never approve (or decline) their own request", () => {
    for (const decision of ["approve", "decline"] as const)
      expect(
        factorResetDecisionVerdict({
          ...decide,
          decision,
          deciderId: decide.requestedBy,
          deciderCapabilities: ["roster", "platform_config"],
        }),
      ).toEqual({ ok: false, refusal: "single_approver" });
  });

  it("refuses self-approval: the target never decides the reset of their own factors", () => {
    for (const decision of ["approve", "decline"] as const)
      expect(
        factorResetDecisionVerdict({
          ...decide,
          decision,
          deciderId: decide.targetId,
          deciderCapabilities: ["roster", "platform_config"],
        }),
      ).toEqual({ ok: false, refusal: "self" });
  });

  it("refuses an approval once the target is off the roster (a decline still closes it)", () => {
    expect(factorResetDecisionVerdict({ ...decide, targetOnRoster: false })).toEqual({
      ok: false,
      refusal: "not_operator",
    });
    expect(
      factorResetDecisionVerdict({ ...decide, decision: "decline", targetOnRoster: false }),
    ).toEqual({ ok: true });
  });

  it("refuses a request that is no longer pending, or has lapsed", () => {
    for (const status of ["approved", "declined", "cancelled", "lapsed"] as const)
      expect(factorResetDecisionVerdict({ ...decide, status })).toEqual({
        ok: false,
        refusal: "not_pending",
      });
    expect(factorResetDecisionVerdict({ ...decide, expiresAt: new Date(now) })).toEqual({
      ok: false,
      refusal: "not_pending",
    });
    expect(factorResetDecisionVerdict({ ...decide, expiresAt: "not a date" })).toEqual({
      ok: false,
      refusal: "not_pending",
    });
  });

  it("checks in an order that tells someone who may not decide nothing about the request", () => {
    expect(
      factorResetDecisionVerdict({
        ...decide,
        deciderCapabilities: ["support"],
        deciderFactorFresh: false,
        deciderId: decide.requestedBy,
        status: "approved",
      }),
    ).toEqual({ ok: false, refusal: "not_allowed" });
  });
});

describe("withdrawing a request", () => {
  const cancel = {
    ...decide,
    decision: "cancel" as const,
    deciderId: decide.requestedBy,
    deciderFactorFresh: false,
  };

  it("only the asker, still holding roster, while it is pending", () => {
    expect(factorResetDecisionVerdict(cancel)).toEqual({ ok: true });
    expect(factorResetDecisionVerdict({ ...cancel, deciderId: "usr_second" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(factorResetDecisionVerdict({ ...cancel, deciderId: decide.targetId })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
    expect(
      factorResetDecisionVerdict({ ...cancel, deciderCapabilities: ["platform_config"] }),
    ).toEqual({ ok: false, refusal: "not_allowed" });
    expect(factorResetDecisionVerdict({ ...cancel, status: "approved" })).toEqual({
      ok: false,
      refusal: "not_pending",
    });
  });
});

describe("the request's life", () => {
  it("is open for 24 hours, then reads as lapsed", () => {
    expect(FACTOR_RESET_OPEN_MS).toBe(24 * 3_600_000);
    const expiresAt = new Date(now + FACTOR_RESET_OPEN_MS);
    expect(factorResetStatusNow({ status: "pending", expiresAt, now })).toBe("pending");
    expect(
      factorResetStatusNow({ status: "pending", expiresAt, now: now + FACTOR_RESET_OPEN_MS }),
    ).toBe("lapsed");
    expect(
      factorResetStatusNow({ status: "approved", expiresAt, now: now + FACTOR_RESET_OPEN_MS }),
    ).toBe("approved");
  });

  it("reads an unknown stored status as lapsed (fail closed)", () => {
    expect(factorResetStatusOf("approved")).toBe("approved");
    expect(factorResetStatusOf("something else")).toBe("lapsed");
    expect(factorResetStatusOf(null)).toBe("lapsed");
  });
});
