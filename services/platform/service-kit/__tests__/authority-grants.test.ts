import { resolvePermissions } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import type { AuthorityPrincipal, GrantData } from "../auth-data";
import { toIamGrants } from "../grants";

/*
 * Oversight's authority-only keys through the one path every permission check takes (ACA-878, CTO
 * ruling 29 Nov): an official holds only their authority role's bundle; an academy member never holds
 * an authority-only key, whatever grant was stored.
 */

const authority = (role: string): AuthorityPrincipal => ({
  authorityID: "aut_0193a1b2c3d4e5f6a7b8c9d0e1f2a3b4",
  role,
  admin: true,
  allReach: true,
  officeIDs: [],
  areaIDs: [],
  sports: null,
});

const stored = (over: Partial<GrantData>): GrantData => ({
  id: "grt_x",
  role: null,
  permission: null,
  scopePath: "root",
  conditions: [],
  startsAt: null,
  expiresAt: null,
  ...over,
});

const KEYS = ["oversight.answers.permit", "oversight.answers.settings"] as const;

/** The answer keys the grants hold, in KEYS order. */
const held = (grants: ReturnType<typeof toIamGrants>) => {
  const r = resolvePermissions(grants, null);
  return KEYS.filter((p) => r.has(p));
};

const officialGrants = (role: string) =>
  toIamGrants({ userID: "usr_a", grants: [], principal: "authority", authority: authority(role) });

describe("toIamGrants and authority-only keys", () => {
  it("the settings key only through the head of licensing, the permit key only through the inspector", () => {
    expect(held(officialGrants("head_of_licensing"))).toEqual(["oversight.answers.settings"]);
    expect(held(officialGrants("inspector"))).toEqual(["oversight.answers.permit"]);
    for (const role of [
      "chairman",
      "safeguarding_lead",
      "analyst",
      "technical_director",
      "call_centre",
      "auditor",
      "owner",
    ])
      expect(held(officialGrants(role)), role).toEqual([]);
  });

  it("an authority principal never carries an academy grant, nor anything without its authority", () => {
    const owner = stored({ role: "owner" });
    expect(
      toIamGrants({
        userID: "usr_a",
        grants: [owner],
        principal: "authority",
        authority: authority("chairman"),
      }),
    ).toEqual([]);
    expect(
      toIamGrants({ userID: "usr_a", grants: [owner], principal: "authority", authority: null }),
    ).toEqual([]);
  });

  it("an academy owner or admin never holds either, and a stored grant naming one is dropped", () => {
    for (const role of ["owner", "admin"])
      expect(held(toIamGrants({ userID: "usr_m", grants: [stored({ role })] })), role).toEqual([]);
    for (const permission of KEYS) {
      const smuggled = stored({ permission });
      expect(toIamGrants({ userID: "usr_m", grants: [smuggled] }), permission).toEqual([]);
      expect(
        toIamGrants({ userID: "usr_m", grants: [smuggled], principal: "member" }),
        permission,
      ).toEqual([]);
    }
  });

  it("keeps an academy member's other grants as they were", () => {
    const g = toIamGrants({ userID: "usr_m", grants: [stored({ permission: "athletes.view" })] });
    expect(g).toHaveLength(1);
    expect(resolvePermissions(g, null).has("athletes.view")).toBe(true);
  });
});
