import { describe, expect, it } from "vitest";

import {
  blockPlayers,
  PLAN_MAX_GROUPS,
  PlanContentSchema,
  PLAN_CHANGE_NOTES_KEPT,
  planGroupProblem,
  planPruneNote,
  prunedFromPlanGroups,
  prunePlanGroups,
  withPlanChangeNote,
  PLAN_SHARE_BODY_MAX,
  planShareMessage,
  type PlanBlock,
  type PlanContent,
  type PlanGroup,
} from "../session-plan";

/*
 * Row 26: a session plan splits the squad into groups, each run by one of the team's coaches, and
 * a block can be for some groups only. Players and coaches are ids checked against the team.
 */

const block = (id: string, groupIds?: string[]): PlanBlock => ({
  id,
  phase: "drill",
  title: `Block ${id}`,
  drillId: null,
  durationMin: 15,
  intensity: 3,
  notes: null,
  ...(groupIds ? { groupIds } : {}),
});

const group = (
  id: string,
  athleteIds: string[],
  coachStaffId: string | null = null,
): PlanGroup => ({
  id,
  name: `Group ${id}`,
  coachStaffId,
  athleteIds,
});

const team = {
  athleteIds: new Set(["ath_1", "ath_2", "ath_3"]),
  coachStaffIds: new Set(["stf_head", "stf_assistant"]),
};

const plan = (over: Partial<PlanContent> = {}): PlanContent => ({
  objectives: "",
  blocks: [block("b1"), block("b2", ["g1"])],
  groups: [group("g1", ["ath_1", "ath_2"], "stf_assistant"), group("g2", ["ath_3"], "stf_head")],
  ...over,
});

describe("plan groups", () => {
  it("parses a plan with groups, and one saved before groups existed", () => {
    expect(PlanContentSchema.safeParse(plan()).success).toBe(true);
    expect(PlanContentSchema.safeParse({ objectives: "", blocks: [block("b1")] }).success).toBe(
      true,
    );
    expect(
      PlanContentSchema.safeParse(
        plan({ groups: Array.from({ length: PLAN_MAX_GROUPS + 1 }, (_, i) => group(`g${i}`, [])) }),
      ).success,
    ).toBe(false);
    expect(
      PlanContentSchema.safeParse(plan({ groups: [{ ...group("g1", []), name: " " }] })).success,
    ).toBe(false);
  });

  it("accepts groups of the team's players run by its coaches", () => {
    expect(planGroupProblem(plan(), team)).toBeNull();
  });

  it("refuses a player twice, a player or coach from outside the team, and a shared id", () => {
    expect(
      planGroupProblem(plan({ groups: [group("g1", ["ath_1"]), group("g2", ["ath_1"])] }), team),
    ).toMatch(/two groups/);
    expect(planGroupProblem(plan({ groups: [group("g1", ["ath_9"])] }), team)).toMatch(
      /isn't in this squad/,
    );
    expect(planGroupProblem(plan({ groups: [group("g1", [], "stf_other")] }), team)).toMatch(
      /doesn't coach this team/,
    );
    expect(planGroupProblem(plan({ groups: [group("g1", []), group("g1", [])] }), team)).toMatch(
      /share an id/,
    );
  });

  it("refuses a block for a group the plan doesn't have", () => {
    expect(planGroupProblem(plan({ blocks: [block("b1", ["g7"])] }), team)).toMatch(/doesn't have/);
  });

  it("keeps players and coaches out of a plan without a team, names alone are fine", () => {
    expect(
      planGroupProblem(plan({ groups: [group("g1", [])], blocks: [block("b1", ["g1"])] }), null),
    ).toBeNull();
    expect(planGroupProblem(plan(), null)).not.toBeNull();
  });

  it("prunes a player who left and a coach who no longer coaches, keeping the groups", () => {
    const left = {
      athleteIds: new Set(["ath_1", "ath_3"]),
      coachStaffIds: new Set(["stf_head"]),
    };
    const pruned = prunePlanGroups(plan().groups ?? [], left);
    expect(pruned).toEqual([group("g1", ["ath_1"], null), group("g2", ["ath_3"], "stf_head")]);
    expect(planGroupProblem(plan({ groups: pruned }), left)).toBeNull();
    expect(prunePlanGroups(plan().groups ?? [], null)).toEqual([group("g1", []), group("g2", [])]);
    expect(prunePlanGroups(plan().groups ?? [], team)).toEqual(plan().groups);
  });

  it("answers a block's players from its groups, or the whole squad", () => {
    const p = plan();
    expect(blockPlayers(p, block("x"))).toBeNull();
    expect(blockPlayers(p, block("x", ["g1"]))).toEqual(["ath_1", "ath_2"]);
    expect(blockPlayers(p, block("x", ["g1", "g2"]))).toEqual(["ath_1", "ath_2", "ath_3"]);
  });
});

describe("a plan's change note for whoever the prune took out", () => {
  const names: Record<string, string> = {
    ath_2: "Kid1 F.",
    ath_3: "Kid2 F.",
    stf_assistant: "Lina Assist",
    stf_head: "Omar Head",
  };
  const name = {
    player: (id: string) => names[id] ?? null,
    coach: (id: string) => names[id] ?? null,
  };
  const at = "2026-11-28T10:00:00.000Z";
  const before = plan().groups ?? [];

  it("names the players who left the squad, ids alongside", () => {
    const squad = { athleteIds: new Set(["ath_1", "ath_3"]), coachStaffIds: team.coachStaffIds };
    const pruned = prunedFromPlanGroups(before, prunePlanGroups(before, squad));
    expect(pruned).toEqual({ athleteIds: ["ath_2"], coachStaffIds: [] });
    expect(planPruneNote(pruned, name, at)).toEqual({
      at,
      text: "Removed from groups: Kid1 F. (left the squad)",
      players: [{ id: "ath_2", name: "Kid1 F." }],
      coaches: [],
    });
  });

  it("names a coach who no longer coaches the team", () => {
    const squad = { athleteIds: team.athleteIds, coachStaffIds: new Set(["stf_head"]) };
    const pruned = prunedFromPlanGroups(before, prunePlanGroups(before, squad));
    expect(pruned).toEqual({ athleteIds: [], coachStaffIds: ["stf_assistant"] });
    expect(planPruneNote(pruned, name, at)?.text).toBe("Lina Assist no longer coaches this team");
  });

  it("puts players and coaches in one note, and falls back when no read names someone", () => {
    const squad = { athleteIds: new Set(["ath_1"]), coachStaffIds: new Set<string>() };
    const pruned = prunedFromPlanGroups(before, prunePlanGroups(before, squad));
    const note = planPruneNote(pruned, { player: () => null, coach: name.coach }, at);
    expect(note?.text).toBe(
      "Removed from groups: a player, a player (left the squad). Lina Assist and Omar Head no longer coach this team",
    );
    expect(note?.players.map((p) => p.id)).toEqual(["ath_2", "ath_3"]);
    expect(planPruneNote({ athleteIds: [], coachStaffIds: ["stf_x"] }, name, at)?.text).toBe(
      "A coach no longer coaches this team",
    );
  });

  it("writes nothing when the prune took no one out", () => {
    const pruned = prunedFromPlanGroups(before, prunePlanGroups(before, team));
    expect(pruned).toEqual({ athleteIds: [], coachStaffIds: [] });
    expect(planPruneNote(pruned, name, at)).toBeNull();
  });

  it("keeps the newest notes first, up to the cap", () => {
    const note = (i: number) => ({ at, text: `n${i}`, players: [], coaches: [] });
    let notes = withPlanChangeNote(null, note(0));
    for (let i = 1; i <= PLAN_CHANGE_NOTES_KEPT; i++) notes = withPlanChangeNote(notes, note(i));
    expect(notes).toHaveLength(PLAN_CHANGE_NOTES_KEPT);
    expect(notes[0]?.text).toBe(`n${PLAN_CHANGE_NOTES_KEPT}`);
    expect(notes.at(-1)?.text).toBe("n1");
  });
});

describe("sending a plan to the other coaches", () => {
  const names: Record<string, string> = { stf_assistant: "Sara K.", stf_head: "Omar B." };
  const coachName = (id: string) => names[id] ?? null;

  it("lists blocks with minutes and groups, groups with their coach and a count, never a player", () => {
    const m = planShareMessage(
      { title: "Pressing triggers", ...plan({ objectives: "Win it back in 5 seconds" }) },
      {
        session: "Tue 25 Nov, 17:00",
        note: " Bring bibs ",
        coachName,
        link: "/studio/plans/spl_1",
      },
    );
    expect(m.subject).toBe("Session plan: Pressing triggers");
    expect(m.body).toContain("Pressing triggers · Tue 25 Nov, 17:00");
    expect(m.body).toContain("Objectives: Win it back in 5 seconds");
    expect(m.body).toContain("Plan (30 min)");
    expect(m.body).toContain("1. Drill · Block b1 · 15 min");
    expect(m.body).toContain("2. Drill · Block b2 · 15 min (Group g1)");
    expect(m.body).toContain("Group g1: Sara K., 2 players");
    expect(m.body).toContain("Group g2: Omar B., 1 player");
    expect(m.body).toContain("Note: Bring bibs");
    expect(m.body).toContain("Open in Coach Studio: /studio/plans/spl_1");
    expect(m.body).not.toMatch(/ath_/);
  });

  it("cuts a long block list to fit Messages, and says how many it left out", () => {
    const blocks = Array.from({ length: 40 }, (_, i) => ({
      ...block(`b${i}`),
      title: `${"Long block title ".repeat(4)}${i}`.slice(0, 80),
    }));
    const m = planShareMessage(
      { title: "Long", objectives: "", blocks, groups: [] },
      { session: null, note: "x".repeat(900), coachName, link: "/studio/plans/spl_2" },
    );
    expect(m.body.length).toBeLessThanOrEqual(PLAN_SHARE_BODY_MAX);
    expect(m.body).toMatch(/… and \d+ more/);
    expect(m.body).toContain(`Note: ${"x".repeat(500)}`);
    expect(m.body).not.toContain("x".repeat(501));
    expect(m.body).toContain("Open in Coach Studio: /studio/plans/spl_2");
  });
});
