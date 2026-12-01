import { describe, expect, it } from "vitest";

import { COMMON_PASSWORDS, isCommonPassword } from "../common-passwords";
import {
  ACADEMY_MIN_LENGTH_CEILING,
  checkAcademySecurityValues,
  effectivePasswordPolicy,
  effectiveSessionMaxAgeHours,
  firstPasswordProblem,
  passwordChecklist,
  PLATFORM_PASSWORD_MINIMUM,
  PLATFORM_SESSION_MAX_HOURS,
  type AcademySecurityValues,
} from "../password-policy";

/** A small seeded generator: property tests without a dependency. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("Property 3: the password rule is layered and stricter-only", () => {
  it("the Platform Minimum is 8–128 with the breach check on", () => {
    expect(effectivePasswordPolicy()).toEqual({ minLength: 8, maxLength: 128, breachCheck: true });
  });

  it("the effective minimum is the strictest valid academy minimum, never below the floor", () => {
    const r = rng(44);
    for (let i = 0; i < 500; i++) {
      const academies: AcademySecurityValues[] = Array.from(
        { length: Math.floor(r() * 4) },
        () => ({
          minLength: Math.floor(r() * 80) - 5,
        }),
      );
      const valid = academies
        .map((a) => a.minLength!)
        .filter((m) => m >= 8 && m <= ACADEMY_MIN_LENGTH_CEILING);
      const expected = Math.max(8, ...valid);
      const p = effectivePasswordPolicy(academies);
      expect(p.minLength).toBe(expected);
      expect(p.maxLength).toBe(128);
      // Adding another academy never loosens the rule.
      const more = effectivePasswordPolicy([...academies, { minLength: Math.floor(r() * 70) }]);
      expect(more.minLength).toBeGreaterThanOrEqual(p.minLength);
    }
  });

  it("the session lifetime is the shortest academy value, capped by the platform", () => {
    expect(effectiveSessionMaxAgeHours()).toBe(PLATFORM_SESSION_MAX_HOURS);
    expect(
      effectiveSessionMaxAgeHours([{ sessionMaxAgeHours: 48 }, { sessionMaxAgeHours: 12 }]),
    ).toBe(12);
    expect(effectiveSessionMaxAgeHours([{ sessionMaxAgeHours: 10_000 }])).toBe(
      PLATFORM_SESSION_MAX_HOURS,
    );
    expect(effectiveSessionMaxAgeHours([{ sessionMaxAgeHours: 0 }])).toBe(
      PLATFORM_SESSION_MAX_HOURS,
    );
  });

  it("accepts iff length is in range and the password is not common", () => {
    const r = rng(7);
    const alphabet = "abcdefghijklmnopqrstuvwxyzABC0123456789 !é😀";
    for (let i = 0; i < 500; i++) {
      const policy = effectivePasswordPolicy([{ minLength: 8 + Math.floor(r() * 10) }]);
      const len = Math.floor(r() * 140);
      const pwd = Array.from(
        { length: len },
        () => [...alphabet][Math.floor(r() * [...alphabet].length)],
      ).join("");
      const ok = len >= policy.minLength && len <= 128 && !isCommonPassword(pwd);
      expect(firstPasswordProblem(policy, pwd) === null).toBe(ok);
    }
  });

  it("refuses common passwords whatever their case, and lists the rules in order", () => {
    const policy = effectivePasswordPolicy();
    expect(firstPasswordProblem(policy, "Password123")?.id).toBe("not_common");
    expect(firstPasswordProblem(policy, "QWERTYUIOP")?.id).toBe("not_common");
    expect(firstPasswordProblem(policy, "short")?.id).toBe("min_length");
    expect(firstPasswordProblem(policy, "correct horse battery")).toBeNull();
    expect(passwordChecklist(policy, "").map((r) => [r.id, r.ok])).toEqual([
      ["min_length", false],
      ["max_length", true],
      ["not_common", false],
    ]);
  });

  it("keeps only deny-list entries the minimum length would not already refuse", () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThan(300);
    for (const p of COMMON_PASSWORDS)
      expect(p.length).toBeGreaterThanOrEqual(PLATFORM_PASSWORD_MINIMUM.minLength);
  });

  it("an academy value weaker than the platform is refused, naming the bound (5.7)", () => {
    expect(
      checkAcademySecurityValues({ minLength: 12, breachCheck: true, sessionMaxAgeHours: 24 }),
    ).toEqual([]);
    expect(checkAcademySecurityValues({ minLength: 6 })).toEqual([
      { field: "minLength", bound: "at least 8" },
    ]);
    expect(checkAcademySecurityValues({ minLength: 65 })).toEqual([
      { field: "minLength", bound: "at most 64" },
    ]);
    expect(checkAcademySecurityValues({ breachCheck: false })).toEqual([
      { field: "breachCheck", bound: "must stay on" },
    ]);
    expect(checkAcademySecurityValues({ sessionMaxAgeHours: 721 })).toEqual([
      { field: "sessionMaxAgeHours", bound: "at most 720" },
    ]);
  });
});
