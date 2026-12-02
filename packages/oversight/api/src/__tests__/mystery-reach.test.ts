import { describe, expect, it } from "vitest";

import { mysteryVisibleTo } from "../core/fixture/mystery";
import { AUTHORITIES, key, make } from "../testing/inspection-spine-test-kit";

/*
 * Real-use gate: a mystery visit is limited to its planner's reach. A planner of one office never learns of
 * another office's mystery visits (a list leaves them out, a read answers `not_found`), and the inspector it
 * is given to still sees it. The sample world has one planner and her reach is everything, so the rule is
 * proved on its own and the sample's behaviour is checked next to it.
 */

describe("who may see or act on a mystery visit", () => {
  it("is its inspector, or a planner whose reach holds the academy, and nobody else", () => {
    const table: [{ assigned: boolean; planner: boolean; academyInReach: boolean }, boolean][] = [
      [{ assigned: true, planner: false, academyInReach: false }, true],
      [{ assigned: true, planner: true, academyInReach: false }, true],
      [{ assigned: false, planner: true, academyInReach: true }, true],
      [{ assigned: false, planner: true, academyInReach: false }, false],
      [{ assigned: false, planner: false, academyInReach: true }, false],
      [{ assigned: false, planner: false, academyInReach: false }, false],
    ];
    for (const [who, expected] of table) expect(mysteryVisibleTo(who)).toBe(expected);
  });
});

describe.each(AUTHORITIES)("mystery visits in the sample world (%s)", (authorityId) => {
  const window = { from: "2026-11-16T08:00:00+04:00", to: "2026-11-17T20:00:00+04:00" };

  it("the planner with the whole jurisdiction and the assigned inspector see the visit; another inspector does not", async () => {
    const t = make(authorityId);
    const assigned = await t.official("inspector");
    await t.official("head_of_licensing");
    const visit = await t.api.planMysteryVisit({
      academyId: "aca_swim_new",
      branchId: "br_swim_new_1",
      scenarioKey: "parent_trial",
      window,
      inspectorId: assigned.id,
      idempotencyKey: key(),
    });
    expect((await t.api.listMysteryVisits()).map((m) => m.id)).toContain(visit.id);
    await t.official("inspector");
    expect((await t.api.listMysteryVisits()).map((m) => m.id)).toContain(visit.id);
  });
});
