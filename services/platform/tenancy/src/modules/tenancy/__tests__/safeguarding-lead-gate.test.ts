/**
 * @file safeguarding-lead-gate.test.ts
 * @description The go-live gate's safeguarding lead item (ACA-2881; ACA-3101 go-live, CTO ruling
 * 2 Dec): it clears once the academy has at least one accepted lead, branch or root. Naming a lead
 * (iam dsl-nominations.ts) gives the `dsl` grant only on acceptance; safety's rota follows that
 * grant and answers `leadCount` (the root's leads) and `anyLeadCount` (leads anywhere in the
 * academy), which this item reads. An open offer gives no grant, so the rota, the item and the gate
 * stay as they were. Branch leads only: the item is done (go-live allowed) and its detail says
 * `academyWide: false`, which the console shows as a to-do, never a blocker.
 *
 * Purpose: pin that `safeguarding_lead` is `todo` and blocks go-live with no lead (an open offer
 * included), is `done` with branch leads only (academyWide false: the to-do shows), and is `done`
 * with academyWide true once a root lead exists.
 * Boundary: pure: requirements-view.ts and the domain gate only; no service, client or database.
 * Runtime: vitest (node).
 * Governing contract: Linear ACA-2881; ACA-3101 (CTO ruling 2 Dec); ACA-2165 (the requirements gate).
 */
import { goLiveGate } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  academyWideLead,
  anyLeadCountOf,
  buildRequirements,
  requirementRowsOf,
  safeguardingLeadStatus,
  type RequirementsInput,
  type SafetyFactsLite,
} from "../../requirements/functions/requirements-view.function";

/** Safety's answer: `root` leads of the academy root, `any` leads anywhere (branch or root). */
const facts = (root: number, any: number): SafetyFactsLite => ({
  leadCount: root,
  anyLeadCount: any,
  coaches: [],
});

/** An academy with nothing done but the facts the test sets. */
const input = (safety: SafetyFactsLite | null): RequirementsInput => ({
  businessType: "academy",
  cardPayments: false,
  foundingOffer: false,
  items: [],
  requests: [],
  business: null,
  registerKnown: true,
  acceptances: [],
  founding: null,
  pay: null,
  safety,
  verifiedAt: null,
});

const leadRow = (safety: SafetyFactsLite | null) =>
  requirementRowsOf(input(safety)).find((r) => r.key === "safeguarding_lead");

const blocked = (safety: SafetyFactsLite | null) =>
  goLiveGate(requirementRowsOf(input(safety))).blocked;

const leadDetail = (safety: SafetyFactsLite | null) =>
  buildRequirements(input(safety)).items.find((i) => i.key === "safeguarding_lead")?.detail;

describe("go-live: the safeguarding lead item (ACA-2881, ACA-3101)", () => {
  it("no lead (no offer, or an offer still open): to do, and it blocks going live", () => {
    expect(safeguardingLeadStatus(facts(0, 0))).toBe("todo");
    expect(safeguardingLeadStatus(null)).toBe("todo");
    expect(leadRow(facts(0, 0))).toMatchObject({ status: "todo", gates: true });
    expect(blocked(facts(0, 0))).toContain("safeguardingLead");
    expect(leadDetail(facts(0, 0))).toEqual({
      kind: "safeguarding_lead",
      leadCount: 0,
      academyWide: false,
    });
  });

  it("branch leads only: done, go-live allowed, and the academy-wide lead is a to-do (academyWide false)", () => {
    expect(safeguardingLeadStatus(facts(0, 2))).toBe("done");
    expect(leadRow(facts(0, 2))).toMatchObject({ status: "done", gates: true });
    expect(blocked(facts(0, 2))).not.toContain("safeguardingLead");
    expect(leadDetail(facts(0, 2))).toEqual({
      kind: "safeguarding_lead",
      leadCount: 2,
      academyWide: false,
    });
  });

  it("a root lead: fully done (academyWide true, no to-do), and the gate no longer blocks", () => {
    expect(safeguardingLeadStatus(facts(1, 1))).toBe("done");
    expect(leadRow(facts(1, 3))).toMatchObject({ status: "done" });
    expect(blocked(facts(1, 3))).not.toContain("safeguardingLead");
    expect(leadDetail(facts(1, 3))).toEqual({
      kind: "safeguarding_lead",
      leadCount: 3,
      academyWide: true,
    });
  });

  it("a root lead is a lead anywhere too (the larger count is taken)", () => {
    expect(anyLeadCountOf(facts(1, 0))).toBe(1);
    expect(safeguardingLeadStatus(facts(1, 0))).toBe("done");
    expect(academyWideLead(facts(1, 0))).toBe(true);
  });

  it("safety unreachable reads as no lead (never cleared by a missing answer)", () => {
    expect(leadRow(null)).toMatchObject({ status: "todo" });
    expect(blocked(null)).toContain("safeguardingLead");
    expect(anyLeadCountOf(null)).toBeNull();
    expect(academyWideLead(null)).toBe(false);
    expect(leadDetail(null)).toEqual({
      kind: "safeguarding_lead",
      leadCount: null,
      academyWide: false,
    });
  });
});
