/**
 * @file safeguarding-lead.test.ts
 * @description The shared safeguarding lead rule (ACA-3088), pure: the one function safety's rota
 * (`holdsDslNow`) and iam (`isDslHolderGrant`, `safeguardingLeadHolders`) both decide with.
 *
 *   a `dsl` grant on the root, unconditioned, in force is a lead · on a branch, with a condition,
 *   another role, a permission grant, not started, ended, revoked or with an unreadable date is not
 *   · Date and ISO-string instants answer the same · the holder list is sorted, unique, leads only.
 *
 * Purpose: pin the rule both services share, so a change to it changes both at once.
 * Boundary: test-only; made-up ids, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3088; ACA-2910.
 */
import { describe, expect, it } from "vitest";

import {
  holdsSafeguardingLead,
  isSafeguardingLeadGrant,
  SAFEGUARDING_LEAD_ROLE,
  safeguardingLeadIds,
  type SafeguardingLeadGrant,
} from "../safeguarding-lead";

const ROOT = "t_root";
const NOW = new Date("2026-12-02T12:00:00.000Z");
const HOUR = 3_600_000;
const before = new Date(NOW.getTime() - HOUR);
const after = new Date(NOW.getTime() + HOUR);

const lead: SafeguardingLeadGrant = {
  role: "dsl",
  scopePath: ROOT,
  conditions: [],
  startsAt: null,
  expiresAt: null,
  revokedAt: null,
};

describe("isSafeguardingLeadGrant (ACA-3088: one rule for the rota and iam)", () => {
  it("the role is dsl", () => {
    expect(SAFEGUARDING_LEAD_ROLE).toBe("dsl");
  });

  it("a dsl grant on the academy root, unconditioned, in force, is a lead", () => {
    expect(isSafeguardingLeadGrant(lead, ROOT, NOW)).toBe(true);
    // Absent optional fields read as "none" (GrantData from iam's resolve has no revokedAt).
    expect(isSafeguardingLeadGrant({ role: "dsl", scopePath: ROOT }, ROOT, NOW)).toBe(true);
    // Started before now, ending after now.
    expect(
      isSafeguardingLeadGrant({ ...lead, startsAt: before, expiresAt: after }, ROOT, NOW),
    ).toBe(true);
  });

  it("a dsl grant on a branch is not a lead", () => {
    expect(isSafeguardingLeadGrant({ ...lead, scopePath: `${ROOT}.branch` }, ROOT, NOW)).toBe(
      false,
    );
    // A prefix that only looks like the root is not the root either.
    expect(isSafeguardingLeadGrant({ ...lead, scopePath: `${ROOT}x` }, ROOT, NOW)).toBe(false);
  });

  it("a dsl grant with any condition is not a lead", () => {
    expect(isSafeguardingLeadGrant({ ...lead, conditions: ["own-records"] }, ROOT, NOW)).toBe(
      false,
    );
  });

  it("another role or a single-permission grant is not a lead", () => {
    expect(isSafeguardingLeadGrant({ ...lead, role: "owner" }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, role: null }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, role: undefined }, ROOT, NOW)).toBe(false);
  });

  it("a grant not yet started, ended or revoked is not a lead", () => {
    expect(isSafeguardingLeadGrant({ ...lead, startsAt: after }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, expiresAt: before }, ROOT, NOW)).toBe(false);
    // The end is exclusive: a grant ending exactly now has ended.
    expect(isSafeguardingLeadGrant({ ...lead, expiresAt: NOW }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, revokedAt: before }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, revokedAt: before.toISOString() }, ROOT, NOW)).toBe(
      false,
    );
  });

  it("Date and ISO-string instants answer the same (iam rows vs resolve's GrantData)", () => {
    for (const [startsAt, expiresAt] of [
      [before, after],
      [after, null],
      [null, before],
    ] as const) {
      const asDates = isSafeguardingLeadGrant({ ...lead, startsAt, expiresAt }, ROOT, NOW);
      const asStrings = isSafeguardingLeadGrant(
        {
          ...lead,
          startsAt: startsAt ? startsAt.toISOString() : null,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        },
        ROOT,
        NOW,
      );
      expect(asStrings).toBe(asDates);
    }
  });

  it("an unreadable date or a missing root fails closed", () => {
    expect(isSafeguardingLeadGrant({ ...lead, startsAt: "not a date" }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, expiresAt: "not a date" }, ROOT, NOW)).toBe(false);
    expect(isSafeguardingLeadGrant({ ...lead, scopePath: "" }, "", NOW)).toBe(false);
  });
});

describe("holdsSafeguardingLead / safeguardingLeadIds", () => {
  it("one lead grant among others makes the person a lead; none does not", () => {
    const branch = { ...lead, scopePath: `${ROOT}.branch` };
    const conditioned = { ...lead, conditions: ["own-records"] };
    expect(holdsSafeguardingLead([branch, conditioned, lead], ROOT, NOW)).toBe(true);
    expect(holdsSafeguardingLead([branch, conditioned], ROOT, NOW)).toBe(false);
    expect(holdsSafeguardingLead([], ROOT, NOW)).toBe(false);
  });

  it("lists the leads only, sorted, each once", () => {
    const ids = safeguardingLeadIds(
      [
        { ...lead, userId: "usr_b" },
        { ...lead, userId: "usr_a" },
        { ...lead, userId: "usr_b", startsAt: before },
        { ...lead, userId: "usr_branch", scopePath: `${ROOT}.branch` },
        { ...lead, userId: "usr_cond", conditions: ["own-records"] },
        { ...lead, userId: "usr_owner", role: "owner" },
        { ...lead, userId: "usr_ended", expiresAt: before },
      ],
      ROOT,
      NOW,
    );
    expect(ids).toEqual(["usr_a", "usr_b"]);
  });
});
