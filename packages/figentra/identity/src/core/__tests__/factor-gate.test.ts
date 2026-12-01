import { describe, expect, it } from "vitest";

import { factorRequirement, type GateMembership, type SecurityPolicy } from "../factor-gate";

const DAY = 86_400_000;
const now = new Date("2026-10-04T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * DAY).toISOString();

const policy = (
  graceDays: number,
  activatedDaysAgo: number,
  roles = ["owner"],
): SecurityPolicy => ({
  requireFactorFor: roles as SecurityPolicy["requireFactorFor"],
  graceDays,
  acceptedFactors: ["totp", "passkey"],
  activatedAt: daysAgo(activatedDaysAgo),
});

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("Property 2: the factor gate takes the strictest policy and is monotone", () => {
  it("no requiring policy → none; a factor → challenge", () => {
    expect(factorRequirement([], { totp: false, passkeys: 0 }, now)).toEqual({ kind: "none" });
    expect(
      factorRequirement(
        [{ roles: ["coach"], policy: policy(0, 10), firstSignInAfterPolicy: null }],
        { totp: false, passkeys: 0 },
        now,
      ),
    ).toEqual({ kind: "none" });
    expect(factorRequirement([], { totp: true, passkeys: 1 }, now)).toEqual({
      kind: "challenge",
      factors: ["totp", "backup_code", "passkey"],
    });
  });

  it("grace while it runs, enrol_required once the earliest deadline passes", () => {
    const m: GateMembership = {
      roles: ["owner"],
      policy: policy(14, 3),
      firstSignInAfterPolicy: daysAgo(3),
    };
    expect(factorRequirement([m], { totp: false, passkeys: 0 }, now)).toMatchObject({
      kind: "grace",
      daysLeft: 11,
    });
    const strict: GateMembership = {
      roles: ["admin"],
      policy: policy(0, 1, ["admin"]),
      firstSignInAfterPolicy: daysAgo(1),
    };
    expect(factorRequirement([m, strict], { totp: false, passkeys: 0 }, now)).toMatchObject({
      kind: "enrol_required",
    });
  });

  it("random membership sets: never enrol_required with a factor; adding a policy never relaxes", () => {
    const r = rng(2026);
    const rank = { none: 0, challenge: 0, grace: 1, enrol_required: 2 } as const;
    const withFactor: string[] = [];
    const comparisons: [after: number, before: number][] = [];
    for (let i = 0; i < 400; i++) {
      const ms: GateMembership[] = Array.from({ length: Math.floor(r() * 3) }, () => ({
        roles: [r() < 0.5 ? "owner" : "coach"],
        policy: r() < 0.8 ? policy(Math.floor(r() * 31), Math.floor(r() * 40)) : null,
        firstSignInAfterPolicy: r() < 0.5 ? daysAgo(Math.floor(r() * 40)) : null,
      }));
      const factors = { totp: r() < 0.3, passkeys: r() < 0.3 ? 1 : 0 };
      const res = factorRequirement(ms, factors, now);
      if (factors.totp || factors.passkeys) withFactor.push(res.kind);
      else {
        const extra: GateMembership = {
          roles: ["owner"],
          policy: policy(Math.floor(r() * 31), Math.floor(r() * 40)),
          firstSignInAfterPolicy: null,
        };
        const more = factorRequirement([...ms, extra], factors, now);
        comparisons.push([rank[more.kind], rank[res.kind]]);
      }
    }
    expect(withFactor.length).toBeGreaterThan(0);
    expect(withFactor.filter((kind) => kind !== "challenge")).toEqual([]);
    expect(comparisons.length).toBeGreaterThan(0);
    expect(comparisons.filter(([after, before]) => after < before)).toEqual([]);
  });
});
