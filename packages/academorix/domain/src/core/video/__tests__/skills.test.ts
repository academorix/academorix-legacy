import { describe, expect, it } from "vitest";

import { leaderboardNameGranted, type ConsentEntry } from "../../safety/consent";
import SKILL_RESULT_FIXTURE from "../fixtures/skill-result-v1.json";
import {
  fakeSkillResult,
  parseSkillResult,
  rankSkillScores,
  SKILL_CHALLENGES,
  skillAutoAccepted,
  skillBoardFor,
  skillChallengesFor,
  skillLabelKey,
  skillResultFits,
  type SkillScore,
} from "../skills";

const score = (athleteId: string, value: number, at = "2026-11-12T10:00:00Z"): SkillScore => ({
  athleteId,
  firstName: athleteId.toUpperCase(),
  lastName: "Family",
  value,
  at,
});

describe("skills catalogue (sport-agnostic through sport())", () => {
  it("each ball sport offers challenges its counters understand; others offer none", () => {
    expect(skillChallengesFor("football").map((c) => c.kind)).toEqual([
      "keepups",
      "wall_passes_30s",
      "cone_dribble",
    ]);
    expect(skillChallengesFor("basketball").map((c) => c.kind)).toContain("bounces_30s");
    expect(skillChallengesFor("swimming")).toEqual([]);
    // An unknown sport resolves to generic through sport().
    expect(skillChallengesFor("underwater-hockey").map((c) => c.kind)).toEqual(
      skillChallengesFor("generic").map((c) => c.kind),
    );
  });

  it("wording varies by sport through label keys, never by an if on the sport", () => {
    expect(skillLabelKey("football", "keepups")).toBe("keepups_football");
    expect(skillLabelKey("volleyball", "keepups")).toBe("keepups");
    expect(skillLabelKey("basketball", "bounces_30s")).toBe("bounces_30s_basketball");
  });
});

describe("SkillResultV1", () => {
  it("the worker's shared fixture is a valid keep-ups result", () => {
    const r = parseSkillResult(SKILL_RESULT_FIXTURE);
    if (!r.ok) throw new Error(r.error);
    expect(r.result.counter).toBe("keepups");
    expect(skillResultFits(SKILL_CHALLENGES.keepups, r.result)).toBe(true);
    expect(skillResultFits(SKILL_CHALLENGES.cone_dribble, r.result)).toBe(false);
  });

  it("refuses any field outside the schema (a frame, a face, an athlete id)", () => {
    for (const extra of [{ frame: "…" }, { faceEmbedding: [1, 2] }, { athleteId: "ath_x" }]) {
      const r = parseSkillResult({ ...fakeSkillResult(SKILL_CHALLENGES.keepups), ...extra });
      expect(r.ok).toBe(false);
    }
    const ev = fakeSkillResult(SKILL_CHALLENGES.keepups);
    const withCrop = { ...ev, events: [{ kind: "touch", tMs: 10, crop: "x" }] };
    expect(parseSkillResult(withCrop).ok).toBe(false);
  });

  it("the fake runner's result fits every challenge and is accepted at once", () => {
    for (const def of Object.values(SKILL_CHALLENGES)) {
      const r = fakeSkillResult(def);
      expect(parseSkillResult(r).ok).toBe(true);
      expect(skillResultFits(def, r)).toBe(true);
      expect(skillAutoAccepted(r)).toBe(true);
    }
  });

  it("low confidence or a doubt flag sends the attempt to the coach", () => {
    const base = fakeSkillResult(SKILL_CHALLENGES.keepups);
    expect(skillAutoAccepted({ ...base, confidence: 0.5 })).toBe(false);
    expect(skillAutoAccepted({ ...base, flags: ["ball_lost"] })).toBe(false);
    expect(skillAutoAccepted({ ...base, value: 0 })).toBe(false);
  });
});

describe("rankSkillScores", () => {
  it("best per athlete; higher is better for counts; ties share a rank", () => {
    const r = rankSkillScores(
      [score("a", 10), score("a", 25), score("b", 25), score("c", 12), score("d", 30)],
      "higher",
    );
    expect(r.map((x) => [x.athleteId, x.value, x.rank])).toEqual([
      ["d", 30, 1],
      ["a", 25, 2],
      ["b", 25, 2],
      ["c", 12, 4],
    ]);
  });

  it("lower is better for times", () => {
    const r = rankSkillScores([score("a", 21.5), score("b", 18.2), score("a", 17.9)], "lower");
    expect(r.map((x) => [x.athleteId, x.value, x.rank])).toEqual([
      ["a", 17.9, 1],
      ["b", 18.2, 2],
    ]);
  });
});

describe("skillBoardFor (the leaderboard privacy rule)", () => {
  const ranked = rankSkillScores([score("a", 30), score("b", 20), score("c", 10)], "higher");

  it("coaches see the whole team with full names", () => {
    const rows = skillBoardFor(ranked, { kind: "coach" }, { showNames: false, named: new Set() });
    expect(rows.map((r) => r.name)).toEqual(["A Family", "B Family", "C Family"]);
    expect(rows.every((r) => r.athleteId !== null)).toBe(true);
  });

  it("families see their own child and anonymous ranks by default", () => {
    const rows = skillBoardFor(
      ranked,
      { kind: "family", own: new Set(["b"]) },
      { showNames: false, named: new Set(["a", "c"]) },
    );
    expect(rows).toEqual([
      { rank: 1, value: 30, at: ranked[0]!.at, athleteId: null, name: null, own: false },
      { rank: 2, value: 20, at: ranked[1]!.at, athleteId: "b", name: "B", own: true },
      { rank: 3, value: 10, at: ranked[2]!.at, athleteId: null, name: null, own: false },
    ]);
  });

  it("names appear only when the academy shows names AND the child has consent", () => {
    const rows = skillBoardFor(
      ranked,
      { kind: "family", own: new Set(["b"]) },
      { showNames: true, named: new Set(["a"]) },
    );
    expect(rows.map((r) => r.name)).toEqual(["A", "B", null]);
    // Never another child's id or last name.
    expect(rows.filter((r) => !r.own).every((r) => r.athleteId === null)).toBe(true);
    expect(rows.some((r) => r.name?.includes("Family"))).toBe(false);
  });

  it("the leaderboard_name consent is opt-in and the latest decision wins", () => {
    const e = (granted: boolean, at: string): ConsentEntry => ({
      id: `cns_${at}`,
      athleteId: "ath_a",
      kind: "leaderboard_name",
      granted,
      by: "usr_g",
      byName: "G",
      at,
      note: null,
      textVersion: null,
    });
    expect(leaderboardNameGranted([], "ath_a")).toBe(false);
    expect(leaderboardNameGranted([e(true, "2026-11-01")], "ath_a")).toBe(true);
    expect(leaderboardNameGranted([e(true, "2026-11-01"), e(false, "2026-11-02")], "ath_a")).toBe(
      false,
    );
  });
});
