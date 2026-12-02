/**
 * @file owner-rank.test.ts
 * @description Pure tests of the owner-rank rule (ACA-2894): admin → owner refused, owner → owner
 * allowed, at the root and at a branch, for the owner role, an owner-only permission and a custom
 * role holding one; a conditioned, ended, not-yet-started or branch-only owner grant is not rank
 * over the root; a support session never gives owner rank; a grant without owner rank is untouched.
 * Each rule has a mutation that flips one fact and expects the opposite answer. Runs without
 * Encore (no database, no clients).
 *
 * Purpose: pin owner-rank.ts on its own.
 * Boundary: imports only the pure rule file; never a service, a client or the database.
 * Runtime: vitest (node).
 * Governing contract: Linear ACA-2894 (CTO ruling 30 Nov).
 */
import { describe, expect, it } from "vitest";

import {
  givesOwnerRank,
  OWNER_RANK_FLAG,
  ownerOnlyPermissions,
  ownerRankRefusal,
  ownsAt,
  type CallerGrant,
} from "../actions/owner-rank";

const NOW = new Date("2026-11-30T10:00:00.000Z");
const ROOT = "t_abc";
const BRANCH = `${ROOT}.north`;

const g = (role: string, scopePath = ROOT, over: Partial<CallerGrant> = {}): CallerGrant => ({
  role,
  scopePath,
  conditions: [],
  startsAt: null,
  expiresAt: null,
  ...over,
});

const give = (
  callerGrants: CallerGrant[],
  grant: { role?: string; permission?: string; customPermissions?: string[] },
  scopePath = ROOT,
  supportSession = false,
) =>
  ownerRankRefusal({
    role: grant.role ?? null,
    permission: grant.permission ?? null,
    customPermissions: grant.customPermissions ?? null,
    scopePath,
    callerGrants,
    supportSession,
    now: NOW,
  });

describe("what gives owner rank", () => {
  it("the owner-only permissions are what the owner role holds and the admin role doesn't", () => {
    const only = ownerOnlyPermissions();
    expect(only.has("settings.ownership.transfer")).toBe(true);
    expect(only.has("settings.billing.manage")).toBe(true);
    // Everything an admin holds is outside it.
    expect(only.has("iam.grants.manage")).toBe(false);
  });

  it("the owner role, an owner-only permission, or a custom role holding one", () => {
    expect(givesOwnerRank({ role: "owner", permission: null })).toBe(true);
    expect(givesOwnerRank({ role: null, permission: "settings.ownership.transfer" })).toBe(true);
    expect(
      givesOwnerRank({ role: "custom:x", permission: null, customPermissions: ["settings.*"] }),
    ).toBe(true);
    expect(
      givesOwnerRank({
        role: "custom:x",
        permission: null,
        customPermissions: ["settings.billing.manage"],
      }),
    ).toBe(true);
    // Mutations: an admin role, an ordinary permission, a custom role without one.
    expect(givesOwnerRank({ role: "admin", permission: null })).toBe(false);
    expect(givesOwnerRank({ role: null, permission: "athletes.view" })).toBe(false);
    expect(
      givesOwnerRank({ role: "custom:x", permission: null, customPermissions: ["athletes.view"] }),
    ).toBe(false);
  });

  it("the flag key is iam.ownerRank", () => {
    expect(OWNER_RANK_FLAG).toBe("iam.ownerRank");
  });
});

describe("only an owner gives owner rank", () => {
  it("admin → owner refused, at the root and at a branch", () => {
    const admin = [g("admin")];
    expect(give(admin, { role: "owner" })).toBe("owner_needs_owner");
    expect(give(admin, { role: "owner" }, BRANCH)).toBe("owner_needs_owner");
    expect(give(admin, { permission: "settings.ownership.transfer" })).toBe("owner_needs_owner");
    expect(give(admin, { role: "custom:x", customPermissions: ["settings.billing.manage"] })).toBe(
      "owner_needs_owner",
    );
  });

  it("owner → owner allowed, at the root and at any node under it", () => {
    const owner = [g("owner")];
    expect(give(owner, { role: "owner" })).toBeNull();
    expect(give(owner, { role: "owner" }, BRANCH)).toBeNull();
    expect(give(owner, { permission: "settings.billing.manage" })).toBeNull();
  });

  it("a grant without owner rank is not this rule's business", () => {
    expect(give([g("admin")], { role: "admin" })).toBeNull();
    expect(give([g("coach")], { role: "coach" })).toBeNull();
  });

  it("a direct grant of the owner-only permission is not the owner role", () => {
    const direct: CallerGrant = {
      role: null,
      scopePath: ROOT,
      conditions: [],
      startsAt: null,
      expiresAt: null,
    };
    expect(give([g("admin"), direct], { role: "owner" })).toBe("owner_needs_owner");
  });

  it("mutations: each fact of the caller's owner grant flipped refuses", () => {
    for (const [label, grants, at] of [
      ["a branch owner, giving at the root", [g("owner", BRANCH)], ROOT],
      ["a branch owner, giving at a sibling branch", [g("owner", BRANCH)], `${ROOT}.south`],
      ["a conditioned owner grant", [g("owner", ROOT, { conditions: ["own-records"] })], ROOT],
      ["an ended owner grant", [g("owner", ROOT, { expiresAt: NOW.toISOString() })], ROOT],
      [
        "an owner grant not started yet",
        [g("owner", ROOT, { startsAt: new Date(NOW.getTime() + 60_000).toISOString() })],
        ROOT,
      ],
      ["no grants at all", [], ROOT],
    ] as const)
      expect(give([...grants], { role: "owner" }, at), label).toBe("owner_needs_owner");
    // ...while a branch owner gives owner rank on their own branch.
    expect(give([g("owner", BRANCH)], { role: "owner" }, BRANCH)).toBeNull();
  });

  it("a support session never gives owner rank, even acting for an owner", () => {
    expect(give([g("owner")], { role: "owner" }, ROOT, true)).toBe("owner_needs_owner");
    // Mutation: the same owner in their own session.
    expect(give([g("owner")], { role: "owner" }, ROOT, false)).toBeNull();
  });

  it("ownsAt reads only an owner role over the node", () => {
    expect(ownsAt([g("owner")], BRANCH, NOW)).toBe(true);
    expect(ownsAt([g("admin")], BRANCH, NOW)).toBe(false);
    expect(ownsAt([g("owner", BRANCH)], ROOT, NOW)).toBe(false);
  });
});
