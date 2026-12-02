/**
 * @file org-sso-floor.test.ts
 * @description Purpose: the Ops floor's owner-lockout check folds each organization's answer into
 * the refusal (ACA-2677 item 2). Boundary: the per-organization read is injected; no database, no
 * other service. Runtime: encore test (tenancy).
 * Governing contract: CTO ruling 28 Nov 2026 (owner lockout).
 */
import type { SsoFloorLockout } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { ssoFloorLockout, ssoFloorNotice, type SsoFloorNoticeDeps } from "../actions/org-sso-floor";

/*
 * Turning the floor's "single sign-on required" on binds every organization that allows it and
 * doesn't require it yet; `floorLockoutOf` answers null for the others. The check counts the
 * organizations it binds, keeps only those it would lock an owner or admin out of, and refuses
 * with ids and counts only.
 */

const answers: Record<string, SsoFloorLockout | null> = {
  acc_already: null,
  acc_safe: { accountId: "acc_safe", lockedOut: 0, noDomain: false },
  acc_guests: { accountId: "acc_guests", lockedOut: 2, noDomain: false },
  acc_nodomain: { accountId: "acc_nodomain", lockedOut: 1, noDomain: true },
};
const of = async (id: string) => answers[id] ?? null;

describe("the Ops floor's owner lockout (ACA-2677 item 2)", () => {
  it("allows the floor when nobody would be locked out", async () => {
    const out = await ssoFloorLockout(["acc_already", "acc_safe"], of);
    expect(out).toEqual({ checked: 1, organizations: [], problem: null });
  });

  it("refuses it, naming the organizations by id and counting their owners and admins", async () => {
    const out = await ssoFloorLockout(Object.keys(answers), of);
    expect(out.checked).toBe(3);
    expect(out.organizations.map((o) => o.accountId)).toEqual(["acc_guests", "acc_nodomain"]);
    expect(out.problem).toContain("3 owners or admins in 2 organizations");
    expect(out.problem).toContain("1 has no verified domain");
  });

  it("checks every organization, however many", async () => {
    const ids = Array.from({ length: 21 }, (_, i) => `acc_${i}`);
    const seen: string[] = [];
    await ssoFloorLockout(ids, async (id) => {
      seen.push(id);
      return null;
    });
    expect(seen.sort()).toEqual([...ids].sort());
  });

  it("refuses when an organization can't be read (never fails open)", async () => {
    await expect(
      ssoFloorLockout(["acc_x"], async () => {
        throw new Error("identity down");
      }),
    ).rejects.toThrow("identity down");
  });
});

// ACA-2677 finding 1 (CTO ruling 2 Dec 2026): the floor binds only a tested connection; an
// organization with an untested one sees "finish single sign-on setup" instead.
describe("the finish-setup notice (ACA-2677 finding 1)", () => {
  const deps = (
    connection: "none" | "untested" | "tested",
    floorRequiresSso = true,
    allowsSso = true,
  ): SsoFloorNoticeDeps => ({
    state: async () => ({ floorRequiresSso, connection }),
    allowsSso: async () => allowsSso,
  });

  it("untested connection under the floor: the notice shows", async () => {
    expect(await ssoFloorNotice("acc_a", deps("untested"))).toBe(true);
  });

  it("tested connection: bound by the floor, no notice", async () => {
    expect(await ssoFloorNotice("acc_a", deps("tested"))).toBe(false);
  });

  it("no connection: unchanged, no notice", async () => {
    expect(await ssoFloorNotice("acc_a", deps("none"))).toBe(false);
  });

  it("no floor, or single sign-on not allowed: no notice", async () => {
    expect(await ssoFloorNotice("acc_a", deps("untested", false))).toBe(false);
    expect(await ssoFloorNotice("acc_a", deps("untested", true, false))).toBe(false);
  });

  it("a read that fails hides the notice (it is never a gate)", async () => {
    const down: SsoFloorNoticeDeps = {
      state: async () => {
        throw new Error("identity down");
      },
      allowsSso: async () => true,
    };
    expect(await ssoFloorNotice("acc_a", down)).toBe(false);
  });
});
