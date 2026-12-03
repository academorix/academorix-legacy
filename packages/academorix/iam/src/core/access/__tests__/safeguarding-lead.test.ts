/**
 * @file safeguarding-lead.test.ts
 * @description The shared safeguarding lead rule (ACA-3088, CTO rework ruling 2 Dec), pure: the one
 * function safety (`holdsDslNow`, case access and routing) and iam (`isDslHolderGrant`,
 * `safeguardingLeadHolders`) both decide with.
 *
 *   a root `dsl` grant leads every case in the academy · a branch `dsl` grant leads that branch's
 *   cases only (never the root's, a sibling's, or a look-alike prefix) · a conditioned grant leads a
 *   case only while iam's own evaluator says its conditions hold (and never on an academy-wide
 *   question) · a grant outside its window (not started, ended) is not a lead, inside it is · another
 *   role, a permission grant, a revoked grant or an unreadable date is not · Date and ISO-string
 *   instants answer the same · the rota (`holdsSafeguardingLeadSomewhere`, `safeguardingLeadIds` with
 *   no node) lists the leads of any node, each at its own grant's node.
 *
 * Purpose: pin the rule both services share, so a change to it changes both at once.
 * Boundary: test-only; made-up ids, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3088; ACA-2910.
 */
import { describe, expect, it } from "vitest";

import {
  holdsSafeguardingLead,
  holdsSafeguardingLeadSomewhere,
  isSafeguardingLeadGrant,
  SAFEGUARDING_LEAD_PERMISSION,
  SAFEGUARDING_LEAD_ROLE,
  safeguardingLeadIds,
  type SafeguardingLeadGrant,
  type SafeguardingScopeNode,
} from "../safeguarding-lead";

const ROOT = "t_root";
const NORTH = `${ROOT}.north`;
const SOUTH = `${ROOT}.south`;
const NOW = new Date("2026-12-02T12:00:00.000Z");
const HOUR = 3_600_000;
const before = new Date(NOW.getTime() - HOUR);
const after = new Date(NOW.getTime() + HOUR);

const root: SafeguardingScopeNode = { scopePath: ROOT };
/** A case in a team under the north branch (ids only). */
const northCase: SafeguardingScopeNode = {
  scopePath: `${NORTH}.u12`,
  object: { type: "case", id: "sgc_n", ownerIds: ["tm_u12"] },
};
const southCase: SafeguardingScopeNode = {
  scopePath: `${SOUTH}.u10`,
  object: { type: "case", id: "sgc_s", ownerIds: ["tm_u10"] },
};
const rootCase: SafeguardingScopeNode = {
  scopePath: ROOT,
  object: { type: "case", id: "sgc_r", ownerIds: [] },
};

const lead: SafeguardingLeadGrant = {
  role: "dsl",
  scopePath: ROOT,
  conditions: [],
  startsAt: null,
  expiresAt: null,
  revokedAt: null,
};
const northLead: SafeguardingLeadGrant = { ...lead, scopePath: NORTH };

describe("isSafeguardingLeadGrant (ACA-3088: grants ∩ scope, one rule for safety and iam)", () => {
  it("the role is dsl and the permission is the case reader's", () => {
    expect(SAFEGUARDING_LEAD_ROLE).toBe("dsl");
    expect(SAFEGUARDING_LEAD_PERMISSION).toBe("safeguarding.cases.read");
  });

  it("a root lead leads every case in the academy and the academy-wide question", () => {
    for (const node of [root, rootCase, northCase, southCase])
      expect(isSafeguardingLeadGrant(lead, node, NOW), node.scopePath).toBe(true);
    // Absent optional fields read as "none" (GrantData from iam's resolve has no revokedAt).
    expect(isSafeguardingLeadGrant({ role: "dsl", scopePath: ROOT }, root, NOW)).toBe(true);
  });

  it("a branch lead leads only the cases inside its branch", () => {
    expect(isSafeguardingLeadGrant(northLead, northCase, NOW)).toBe(true);
    expect(isSafeguardingLeadGrant(northLead, { scopePath: NORTH }, NOW)).toBe(true);
    expect(isSafeguardingLeadGrant(northLead, southCase, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant(northLead, rootCase, NOW)).toBe(false);
    // The academy-wide question (the drawer, the accept path) passes the root: not a branch lead.
    expect(isSafeguardingLeadGrant(northLead, root, NOW)).toBe(false);
    // A prefix that only looks like the branch is not inside it.
    expect(isSafeguardingLeadGrant(northLead, { scopePath: `${NORTH}ern.u9` }, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, scopePath: `${ROOT}x` }, root, NOW)).toBe(false);
  });

  it("a conditioned grant leads a case only while iam's evaluator says its conditions hold", () => {
    const ownTeams = { ...northLead, conditions: ["own-teams"] };
    const coach = { id: "usr_coach", teamIds: ["tm_u12"] };
    // Holds: the case belongs to a team the holder coaches.
    expect(isSafeguardingLeadGrant(ownTeams, northCase, NOW, coach)).toBe(true);
    // Fails: another team's case, no relationship facts, or no case at all.
    expect(
      isSafeguardingLeadGrant(ownTeams, northCase, NOW, { id: "usr_coach", teamIds: ["tm_u9"] }),
    ).toBe(false);
    expect(isSafeguardingLeadGrant(ownTeams, northCase, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant(ownTeams, { scopePath: NORTH }, NOW, coach)).toBe(false);
    // The subtree still applies first: a condition can't reach outside the grant's node.
    expect(
      isSafeguardingLeadGrant(ownTeams, southCase, NOW, { id: "usr_coach", teamIds: ["tm_u10"] }),
    ).toBe(false);
    // Every condition must hold; an unknown condition never does.
    expect(
      isSafeguardingLeadGrant(
        { ...northLead, conditions: ["own-teams", "own-records"] },
        northCase,
        NOW,
        coach,
      ),
    ).toBe(false);
    expect(
      isSafeguardingLeadGrant({ ...lead, conditions: ["no-such-condition"] }, rootCase, NOW),
    ).toBe(false);
    // On the academy-wide question a conditioned root grant is no lead (ACA-2910).
    expect(isSafeguardingLeadGrant({ ...lead, conditions: ["own-records"] }, root, NOW)).toBe(
      false,
    );
  });

  it("a grant outside its window is not a lead; inside it is", () => {
    const windowed = { ...northLead, startsAt: before, expiresAt: after };
    expect(isSafeguardingLeadGrant(windowed, northCase, NOW)).toBe(true);
    expect(isSafeguardingLeadGrant(windowed, northCase, new Date(before.getTime() - 1))).toBe(
      false,
    );
    expect(isSafeguardingLeadGrant(windowed, northCase, after)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, startsAt: after }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, expiresAt: before }, root, NOW)).toBe(false);
    // The end is exclusive: a grant ending exactly now has ended.
    expect(isSafeguardingLeadGrant({ ...lead, expiresAt: NOW }, root, NOW)).toBe(false);
  });

  it("another role, a single-permission grant or a revoked grant is not a lead", () => {
    expect(isSafeguardingLeadGrant({ ...lead, role: "owner" }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, role: "admin" }, rootCase, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, role: null }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, role: undefined }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, revokedAt: before }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, revokedAt: before.toISOString() }, root, NOW)).toBe(
      false,
    );
  });

  it("Date and ISO-string instants answer the same (iam rows vs resolve's GrantData)", () => {
    for (const [startsAt, expiresAt] of [
      [before, after],
      [after, null],
      [null, before],
    ] as const) {
      const asDates = isSafeguardingLeadGrant({ ...lead, startsAt, expiresAt }, root, NOW);
      const asStrings = isSafeguardingLeadGrant(
        {
          ...lead,
          startsAt: startsAt ? startsAt.toISOString() : null,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        },
        root,
        NOW,
      );
      expect(asStrings).toBe(asDates);
    }
  });

  it("an unreadable date or a missing node fails closed", () => {
    expect(isSafeguardingLeadGrant({ ...lead, startsAt: "not a date" }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, expiresAt: "not a date" }, root, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, scopePath: "" }, { scopePath: "" }, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant(lead, { scopePath: "" }, NOW)).toBe(false);
  });
});

describe("holdsSafeguardingLead / holdsSafeguardingLeadSomewhere / safeguardingLeadIds", () => {
  it("one lead grant for the node among others makes the person its lead; none does not", () => {
    const conditioned = { ...lead, conditions: ["own-records"] };
    expect(holdsSafeguardingLead([northLead, conditioned, lead], root, NOW)).toBe(true);
    expect(holdsSafeguardingLead([northLead, conditioned], root, NOW)).toBe(false);
    expect(holdsSafeguardingLead([northLead, conditioned], northCase, NOW)).toBe(true);
    expect(holdsSafeguardingLead([northLead], southCase, NOW)).toBe(false);
    expect(holdsSafeguardingLead([], root, NOW)).toBe(false);
  });

  it("rota membership: a lead of any node, each grant at its own node", () => {
    expect(holdsSafeguardingLeadSomewhere([lead], NOW)).toBe(true);
    expect(holdsSafeguardingLeadSomewhere([northLead], NOW)).toBe(true);
    expect(holdsSafeguardingLeadSomewhere([{ ...lead, conditions: ["own-records"] }], NOW)).toBe(
      false,
    );
    expect(holdsSafeguardingLeadSomewhere([{ ...northLead, expiresAt: before }], NOW)).toBe(false);
    expect(holdsSafeguardingLeadSomewhere([{ ...lead, role: "coach" }], NOW)).toBe(false);
  });

  it("lists the leads for a node, or for any node (the rota), sorted, each once", () => {
    const grants = [
      { ...lead, userId: "usr_b" },
      { ...lead, userId: "usr_a" },
      { ...lead, userId: "usr_b", startsAt: before },
      { ...northLead, userId: "usr_north" },
      { ...lead, scopePath: SOUTH, userId: "usr_south" },
      { ...lead, userId: "usr_cond", conditions: ["own-records"] },
      { ...lead, userId: "usr_owner", role: "owner" },
      { ...lead, userId: "usr_ended", expiresAt: before },
    ];
    expect(safeguardingLeadIds(grants, root, NOW)).toEqual(["usr_a", "usr_b"]);
    expect(safeguardingLeadIds(grants, northCase, NOW)).toEqual(["usr_a", "usr_b", "usr_north"]);
    expect(safeguardingLeadIds(grants, southCase, NOW)).toEqual(["usr_a", "usr_b", "usr_south"]);
    expect(safeguardingLeadIds(grants, null, NOW)).toEqual([
      "usr_a",
      "usr_b",
      "usr_north",
      "usr_south",
    ]);
  });
});
