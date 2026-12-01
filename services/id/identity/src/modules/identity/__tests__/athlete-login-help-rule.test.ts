import { describe, expect, it } from "vitest";

import {
  helpCallerVerdict,
  helpDetails,
  helpTargetVerdict,
} from "../actions/athlete-login-help-rule";

/*
 * ACA-2776: identity's half of a guardian helping a minor back into their own login. The guardian
 * acts as themself; the account must be an athlete's own login used nowhere else.
 */

const caller = {
  method: "session",
  readOnly: false,
  actingFor: false,
  purpose: false,
  callerId: "usr_guardian",
  targetId: "usr_athlete",
};

describe("helpCallerVerdict", () => {
  it("lets the guardian act in their own session", () => {
    expect(helpCallerVerdict(caller)).toEqual({ ok: true });
  });

  it("refuses an API key, a read-only or purpose-bound token and a support session", () => {
    for (const c of [
      { ...caller, method: "api_key" },
      { ...caller, readOnly: true },
      { ...caller, purpose: true },
      { ...caller, actingFor: true },
    ])
      expect(helpCallerVerdict(c)).toEqual({ ok: false, refusal: "not_allowed" });
  });

  it("refuses the account acting on itself", () => {
    expect(helpCallerVerdict({ ...caller, targetId: "usr_guardian" })).toEqual({
      ok: false,
      refusal: "not_allowed",
    });
  });
});

describe("helpTargetVerdict", () => {
  const athleteOnly = {
    memberships: [{ here: true, personas: ["athlete"] }],
    staff: false,
    operator: false as const,
    authority: false,
  };

  it("accepts an athlete's own login used only here, with or without its membership yet", () => {
    expect(helpTargetVerdict(athleteOnly)).toEqual({ ok: true });
    expect(helpTargetVerdict({ ...athleteOnly, memberships: [] })).toEqual({ ok: true });
  });

  it("refuses an account used beyond the child's login, before any write", () => {
    const cases = [
      { ...athleteOnly, memberships: [{ here: false, personas: ["athlete"] }] },
      { ...athleteOnly, memberships: [{ here: true, personas: ["athlete", "coach"] }] },
      { ...athleteOnly, memberships: [{ here: true, personas: ["family"] }] },
      { ...athleteOnly, staff: true },
      { ...athleteOnly, operator: true as const },
      { ...athleteOnly, operator: "unknown" as const },
      { ...athleteOnly, authority: true },
    ];
    for (const t of cases)
      expect(helpTargetVerdict(t)).toEqual({ ok: false, refusal: "account_wide" });
  });
});

describe("helpDetails", () => {
  it("carries counts and the channel word only", () => {
    expect(helpDetails({ sessionsEnded: 3, passkeysRemoved: 1, channel: "phone" })).toEqual({
      sessions: 3,
      passkeys: 1,
      invite: "phone",
    });
    expect(helpDetails({ sessionsEnded: 0, passkeysRemoved: 0, channel: null })).toEqual({
      sessions: 0,
      passkeys: 0,
      invite: "none",
    });
  });
});
