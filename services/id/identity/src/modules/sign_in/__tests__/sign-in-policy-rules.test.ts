import { defaultSignInPolicy } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  SIGN_IN_KEYS as K,
  academyHostPolicy,
  optInCopy,
  policyFromSignInValues,
  signInValuesFromOlder,
  stricterFactor,
  tightenToFloor,
} from "../functions/sign-in-policy-rules.function";

// ACA-1463 (ID-D13): security.signIn.* as a realm policy; overrides only tighten the floor.

describe("policyFromSignInValues", () => {
  const base = defaultSignInPolicy("academy");

  it("keeps the base for missing or wrong values", () => {
    expect(policyFromSignInValues({}, base)).toEqual(base);
    expect(
      policyFromSignInValues({ [K.methods]: ["nope"], [K.secondFactor]: "maybe" }, base),
    ).toEqual(base);
  });

  it("reads each key and keeps idle within the session", () => {
    const p = policyFromSignInValues(
      {
        [K.methods]: ["passkey", "sso", "passkey"],
        [K.secondFactor]: "everyone",
        [K.absoluteHours]: 2,
        [K.idleMinutes]: 600,
        [K.stepUpMinutes]: 5,
        [K.ssoRequired]: true,
      },
      base,
    );
    expect(p.methods.allowed).toEqual(["passkey", "sso"]);
    expect(p.secondFactor).toBe("everyone");
    expect(p.session).toEqual({ absoluteHours: 2, idleMinutes: 120 });
    expect(p.stepUp.minutes).toBe(5);
    expect(p.sso.required).toBe(true);
  });

  it("never requires single sign-on where it is not allowed", () => {
    const p = policyFromSignInValues({ [K.methods]: ["passkey"], [K.ssoRequired]: true }, base);
    expect(p.sso.required).toBe(false);
    expect(p.methods.required).toBeNull();
  });
});

describe("tightenToFloor", () => {
  const org = defaultSignInPolicy("organization");

  it("only ever tightens", () => {
    const floor = {
      ...org,
      methods: { allowed: org.methods.allowed.filter((m) => m !== "password"), required: null },
      secondFactor: "staff" as const,
      session: { idleMinutes: 60, absoluteHours: 8 },
      stepUp: { minutes: 5, forRecords: true },
      sso: { required: true, jit: false },
    };
    const t = tightenToFloor(org, floor);
    expect(t.methods.allowed).not.toContain("password");
    expect(t.secondFactor).toBe("staff");
    expect(t.session).toEqual({ idleMinutes: 60, absoluteHours: 8 });
    expect(t.stepUp).toEqual({ minutes: 5, forRecords: true });
    expect(t.sso).toEqual({ required: true, jit: false });
    // A stricter realm keeps its own values.
    const strict = { ...org, secondFactor: "everyone" as const };
    expect(tightenToFloor(strict, floor).secondFactor).toBe("everyone");
  });

  it("a floor that leaves no shared method falls back to the floor's, never to none", () => {
    const realm = { ...org, methods: { allowed: ["password" as const], required: null } };
    const floor = { ...org, methods: { allowed: ["passkey" as const], required: null } };
    expect(tightenToFloor(realm, floor).methods.allowed).toEqual(["passkey"]);
  });

  it("the platform defaults change nothing", () => {
    const floor = policyFromSignInValues({}, org);
    expect(tightenToFloor(org, floor)).toEqual(org);
  });
});

describe("opting in copies the older settings, stricter only", () => {
  it("maps the older keys", () => {
    expect(signInValuesFromOlder({ sessionMaxAgeHours: 12, requireFor: ["owner"] })).toEqual({
      [K.absoluteHours]: 12,
      [K.secondFactor]: "staff",
    });
    expect(signInValuesFromOlder({ sessionMaxAgeHours: null, requireFor: [] })).toEqual({
      [K.secondFactor]: "off",
    });
  });

  it("writes only what is stricter than the current value", () => {
    const current = {
      [K.absoluteHours]: 720,
      [K.idleMinutes]: 10_080,
      [K.secondFactor]: "off",
    };
    expect(optInCopy(current, { sessionMaxAgeHours: 24, requireFor: ["owner"] })).toEqual({
      [K.absoluteHours]: 24,
      [K.idleMinutes]: 1440,
      [K.secondFactor]: "staff",
    });
    const tight = { [K.absoluteHours]: 4, [K.idleMinutes]: 30, [K.secondFactor]: "everyone" };
    expect(optInCopy(tight, { sessionMaxAgeHours: 24, requireFor: ["owner"] })).toEqual({});
  });
});

describe("factor rules", () => {
  it("picks the stricter rule", () => {
    expect(stricterFactor("off", "staff")).toBe("staff");
    expect(stricterFactor("everyone", "staff")).toBe("everyone");
  });

  it("an academy host leaves the staff rule to the role-based enforcement", () => {
    const p = { ...defaultSignInPolicy("academy"), secondFactor: "staff" as const };
    expect(academyHostPolicy(p).secondFactor).toBe("off");
    const all = { ...p, secondFactor: "everyone" as const };
    expect(academyHostPolicy(all).secondFactor).toBe("everyone");
  });
});
