import { describe, expect, it } from "vitest";

import {
  acceptPlan,
  adminOf,
  grantInForce,
  ownerGrantEditProblem,
  ownerGrantGiveProblem,
  ownerGrantRevokeProblem,
  ownersAt,
  ownershipOf,
  type GrantFact,
} from "../actions/ownership-grants";

/*
 * ACA-2774, pure: who owns an academy, who may receive it, what an accepted transfer changes, and
 * the owner role's guard on the ordinary grant paths (an admin can neither give it nor take it).
 */

const ROOT = "scp_root";
const BRANCH = "scp_branch";
const NOW = new Date("2026-12-01T10:00:00Z");
let n = 0;

function g(over: Partial<GrantFact>): GrantFact {
  n += 1;
  return {
    id: `grt_${n}`,
    subjectUserId: "usr_owner",
    role: "owner",
    permission: null,
    scopeId: ROOT,
    scopePath: "root",
    originAccountId: null,
    startsAt: null,
    expiresAt: null,
    revokedAt: null,
    ...over,
  };
}

describe("a grant in force", () => {
  it("is not revoked, has started and has not ended", () => {
    expect(grantInForce(g({}), NOW)).toBe(true);
    expect(grantInForce(g({ revokedAt: NOW }), NOW)).toBe(false);
    expect(grantInForce(g({ startsAt: new Date(NOW.getTime() + 1) }), NOW)).toBe(false);
    expect(grantInForce(g({ expiresAt: NOW }), NOW)).toBe(false);
  });
});

describe("who owns the academy", () => {
  it("an owner grant on the root, direct or through the organization", () => {
    const grants = [
      g({ subjectUserId: "usr_a" }),
      g({ subjectUserId: "usr_b", originAccountId: "acc_1" }),
      g({ subjectUserId: "usr_c", scopeId: BRANCH, scopePath: "root.b" }),
      g({ subjectUserId: "usr_d", revokedAt: NOW }),
      g({ subjectUserId: "usr_e", role: "admin" }),
    ];
    expect([...ownersAt(grants, ROOT, NOW)].sort()).toEqual(["usr_a", "usr_b"]);
    expect(ownershipOf(grants, "usr_a", ROOT, NOW)).toEqual({
      direct: true,
      viaOrganization: false,
    });
    expect(ownershipOf(grants, "usr_b", ROOT, NOW)).toEqual({
      direct: false,
      viaOrganization: true,
    });
    expect(ownershipOf(grants, "usr_c", ROOT, NOW)).toEqual({
      direct: false,
      viaOrganization: false,
    });
  });

  it("an admin is an admin grant on the root in force", () => {
    const grants = [
      g({ subjectUserId: "usr_x", role: "admin" }),
      g({ subjectUserId: "usr_y", role: "admin", scopeId: BRANCH }),
      g({ subjectUserId: "usr_z", role: "admin", expiresAt: NOW }),
      g({ subjectUserId: "usr_w", role: "branch_manager" }),
    ];
    expect(adminOf(grants, "usr_x", ROOT, NOW)).toBe(true);
    expect(adminOf(grants, "usr_y", ROOT, NOW)).toBe(false);
    expect(adminOf(grants, "usr_z", ROOT, NOW)).toBe(false);
    // A guest of a strict organization may be a branch manager, never an admin: never a candidate.
    expect(adminOf(grants, "usr_w", ROOT, NOW)).toBe(false);
  });
});

describe("what an accepted transfer changes for the old owner", () => {
  const owner = g({ id: "grt_owner" });
  const billing = g({ id: "grt_billing", role: null, permission: "settings.billing.manage" });
  const coach = g({ id: "grt_coach", role: "coach", scopeId: BRANCH });
  const viaOrg = g({ id: "grt_org", role: "viewer", originAccountId: "acc_1" });
  const someoneElse = g({ id: "grt_else", subjectUserId: "usr_other" });
  const grants = [owner, billing, coach, viaOrg, someoneElse];

  it("keeps admin: the owner grant and the billing contact go, admin is given, the rest stays", () => {
    expect(
      acceptPlan({ grants, offererId: "usr_owner", rootId: ROOT, afterwards: "admin", now: NOW }),
    ).toEqual({ revoke: ["grt_owner", "grt_billing"], giveAdmin: true });
  });

  it("keeps admin without a second admin grant when they hold one already", () => {
    const admin = g({ id: "grt_admin", role: "admin" });
    expect(
      acceptPlan({
        grants: [...grants, admin],
        offererId: "usr_owner",
        rootId: ROOT,
        afterwards: "admin",
        now: NOW,
      }).giveAdmin,
    ).toBe(false);
  });

  it("leave: every direct grant goes; an organization's grant and other people's stay", () => {
    const plan = acceptPlan({
      grants,
      offererId: "usr_owner",
      rootId: ROOT,
      afterwards: "leave",
      now: NOW,
    });
    expect(plan.revoke.sort()).toEqual(["grt_billing", "grt_coach", "grt_owner"]);
    expect(plan.giveAdmin).toBe(false);
  });

  it("revokes an owner grant whatever its dates (nothing is left to start later)", () => {
    const later = g({ id: "grt_later", startsAt: new Date(NOW.getTime() + 86_400_000) });
    expect(
      acceptPlan({
        grants: [owner, later],
        offererId: "usr_owner",
        rootId: ROOT,
        afterwards: "admin",
        now: NOW,
      }).revoke.sort(),
    ).toEqual(["grt_later", "grt_owner"]);
  });
});

describe("the owner role on the ordinary grant paths", () => {
  const give = (over: Partial<Parameters<typeof ownerGrantGiveProblem>[0]>) =>
    ownerGrantGiveProblem({
      role: "owner",
      permission: null,
      callerOwns: true,
      expiresAt: null,
      conditions: [],
      ...over,
    });

  it("an admin can't give the owner role (to themself or anyone)", () => {
    expect(give({ callerOwns: false })).toBe("owner_change_needs_owner");
  });

  it("an owner may add a co-owner, never with an end date or conditions", () => {
    expect(give({})).toBeNull();
    expect(give({ expiresAt: "2027-01-01T00:00:00Z" })).toBe("owner_never_ends");
    expect(give({ conditions: ["own_teams"] })).toBe("owner_never_ends");
  });

  it("the right to hand the academy over is never a grant of its own, even from an owner", () => {
    expect(give({ role: null, permission: "settings.ownership.transfer" })).toBe(
      "owner_by_transfer_only",
    );
    expect(give({ role: null, permission: "athletes.view", callerOwns: false })).toBeNull();
    expect(give({ role: "admin", callerOwns: false })).toBeNull();
  });

  it("an owner grant is edited by an owner only, never to end or narrow", () => {
    const edit = (over: Partial<Parameters<typeof ownerGrantEditProblem>[0]>) =>
      ownerGrantEditProblem({
        role: "owner",
        callerOwns: true,
        expiresAt: null,
        conditions: [],
        ...over,
      });
    expect(edit({})).toBeNull();
    expect(edit({ callerOwns: false })).toBe("owner_change_needs_owner");
    expect(edit({ expiresAt: NOW })).toBe("owner_never_ends");
    expect(edit({ conditions: ["own_teams"] })).toBe("owner_never_ends");
    expect(edit({ role: "admin", callerOwns: false, expiresAt: NOW })).toBeNull();
  });

  it("an owner grant is taken away by an owner only, and never the last owner's", () => {
    const revoke = (over: Partial<Parameters<typeof ownerGrantRevokeProblem>[0]>) =>
      ownerGrantRevokeProblem({
        role: "owner",
        onRoot: true,
        callerOwns: true,
        owners: new Set(["usr_a", "usr_b"]),
        holderId: "usr_a",
        holderOwnsOtherwise: false,
        ...over,
      });
    expect(revoke({})).toBeNull();
    expect(revoke({ callerOwns: false })).toBe("owner_change_needs_owner");
    expect(revoke({ owners: new Set(["usr_a"]) })).toBe("last_owner");
    // Still an owner through another grant: not the last one going.
    expect(revoke({ owners: new Set(["usr_a"]), holderOwnsOtherwise: true })).toBeNull();
    // An owner grant on a branch (no longer givable) still needs an owner, never counts as the last.
    expect(revoke({ onRoot: false, owners: new Set(["usr_a"]) })).toBeNull();
    expect(revoke({ role: "admin", callerOwns: false })).toBeNull();
  });
});
