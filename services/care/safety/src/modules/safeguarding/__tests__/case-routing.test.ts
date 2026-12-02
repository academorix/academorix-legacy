/**
 * @file case-routing.test.ts
 * @description Who a safeguarding case goes to (ACA-3088, CTO rework ruling 2 Dec), pure:
 *
 *   a root lead hears of every case · a branch lead hears only of their branch's cases (never a
 *   sibling's, never the root's) · a concern in a branch goes to its leads AND the root's leads · a
 *   branch with no lead of its own: the root's leads, and `branchWithoutLead` (Ops alert) · no lead
 *   for the node at all: `noLead` (owners told) · a conditioned grant only while iam's evaluator says
 *   its conditions hold · a grant outside its window is no lead, inside it is · owner and admin
 *   grants never route a case · user ids only.
 *
 * Purpose: pin the routing rule raising and updating a case share.
 * Boundary: test-only; made-up ids, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3088.
 */
import type { SafeguardingLeadGrant, SafeguardingScopeNode } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { caseRouting } from "../functions/case-routing.function";

const ROOT = "t_root";
const NORTH = `${ROOT}.north`;
const SOUTH = `${ROOT}.south`;
const NOW = new Date("2026-12-02T12:00:00.000Z");
const HOUR = 3_600_000;

const dsl = (
  scopePath: string,
  more: Partial<SafeguardingLeadGrant> = {},
): SafeguardingLeadGrant => ({
  role: "dsl",
  scopePath,
  conditions: [],
  startsAt: null,
  expiresAt: null,
  ...more,
});
const at = (scopePath: string, id = "sgc_1"): SafeguardingScopeNode => ({
  scopePath,
  object: { type: "case", id, ownerIds: [] },
});

const academy = new Map<string, SafeguardingLeadGrant[]>([
  ["usr_root", [dsl(ROOT)]],
  ["usr_north", [dsl(NORTH)]],
  ["usr_south", [dsl(SOUTH)]],
  ["usr_owner", [{ ...dsl(ROOT), role: "owner" }]],
  ["usr_admin", [{ ...dsl(ROOT), role: "admin" }]],
]);

describe("caseRouting (ACA-3088: the leads of the case's node)", () => {
  it("a concern in a branch goes to that branch's leads and the root's leads, nobody else", () => {
    const r = caseRouting(academy, at(`${NORTH}.u12`), ROOT, NOW);
    expect(r.recipients).toEqual(["usr_north", "usr_root"]);
    expect(r.rootLeads).toEqual(["usr_root"]);
    expect(r.branchLeads).toEqual(["usr_north"]);
    expect(r.branchWithoutLead).toBe(false);
    expect(r.noLead).toBe(false);
  });

  it("a root lead hears of every case; a branch lead only of their own branch's", () => {
    expect(caseRouting(academy, at(`${SOUTH}.u9`), ROOT, NOW).recipients).toEqual([
      "usr_root",
      "usr_south",
    ]);
    const onRoot = caseRouting(academy, at(ROOT), ROOT, NOW);
    expect(onRoot.recipients).toEqual(["usr_root"]);
    expect(onRoot.branchWithoutLead).toBe(false);
  });

  it("a branch with no lead: its concerns go to the root's leads and Ops is alerted", () => {
    const r = caseRouting(academy, at(`${ROOT}.east.u8`), ROOT, NOW);
    expect(r.recipients).toEqual(["usr_root"]);
    expect(r.branchLeads).toEqual([]);
    expect(r.branchWithoutLead).toBe(true);
    expect(r.noLead).toBe(false);
  });

  it("no lead for the node at all: nobody routed, the owners are told (noLead)", () => {
    const onlyNorth = new Map([["usr_north", [dsl(NORTH)]]]);
    const r = caseRouting(onlyNorth, at(`${SOUTH}.u9`), ROOT, NOW);
    expect(r.recipients).toEqual([]);
    expect(r.noLead).toBe(true);
    expect(r.branchWithoutLead).toBe(true);
    expect(caseRouting(new Map(), at(ROOT), ROOT, NOW).noLead).toBe(true);
  });

  it("owner and admin grants never route a case", () => {
    const r = caseRouting(academy, at(ROOT), ROOT, NOW);
    expect(r.recipients).not.toContain("usr_owner");
    expect(r.recipients).not.toContain("usr_admin");
  });

  it("a branch grant outside its window is no lead; inside it is", () => {
    const windowed = new Map([
      ["usr_root", [dsl(ROOT)]],
      [
        "usr_north",
        [
          dsl(NORTH, {
            startsAt: new Date(NOW.getTime() - HOUR),
            expiresAt: new Date(NOW.getTime() + HOUR),
          }),
        ],
      ],
    ]);
    const inside = caseRouting(windowed, at(`${NORTH}.u12`), ROOT, NOW);
    expect(inside.recipients).toEqual(["usr_north", "usr_root"]);
    const outside = caseRouting(
      windowed,
      at(`${NORTH}.u12`),
      ROOT,
      new Date(NOW.getTime() + 2 * HOUR),
    );
    expect(outside.recipients).toEqual(["usr_root"]);
    expect(outside.branchWithoutLead).toBe(true);
  });

  it("a conditioned grant routes a case only while iam's evaluator says its conditions hold", () => {
    const conditioned = new Map([["usr_cond", [dsl(NORTH, { conditions: ["own-records"] })]]]);
    // The case names no owner the condition could match, so the grant is no lead for it.
    expect(caseRouting(conditioned, at(`${NORTH}.u12`), ROOT, NOW).recipients).toEqual([]);
    const own: SafeguardingScopeNode = {
      scopePath: `${NORTH}.u12`,
      object: { type: "case", id: "sgc_2", ownerIds: ["usr_cond"] },
    };
    expect(caseRouting(conditioned, own, ROOT, NOW).recipients).toEqual(["usr_cond"]);
  });

  it("returns user ids only, sorted and once each", () => {
    const twice = new Map([
      ["usr_b", [dsl(ROOT), dsl(NORTH)]],
      ["usr_a", [dsl(ROOT)]],
    ]);
    const r = caseRouting(twice, at(`${NORTH}.u12`), ROOT, NOW);
    expect(r.recipients).toEqual(["usr_a", "usr_b"]);
    expect(r.rootLeads).toEqual(["usr_a", "usr_b"]);
    for (const id of r.recipients) expect(id).toMatch(/^usr_/);
  });
});
