import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const as = async (email: string, c = createFixtureClient({ latencyMs: 0, now: NOW })) => {
  await c.signIn({ email });
  return c;
};
const dayIso = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString().slice(0, 10);

describe("goals — demo world", () => {
  it("seeds 6–10 athletes across every type and state", async () => {
    const reem = await as("reem@elite.academy");
    const o = await reem.teamGoals();
    const all = [...o.proposals, ...o.behindGoals, ...o.dueSoonGoals, ...o.recentlyAchieved];
    expect(o.counts.proposed).toBeGreaterThanOrEqual(1);
    expect(o.counts.achieved).toBeGreaterThanOrEqual(1);
    expect(o.counts.active).toBeGreaterThanOrEqual(5);
    expect(o.counts.declined + o.counts.dropped + o.counts.missed).toBeGreaterThanOrEqual(2);
    expect(o.behind).toBeGreaterThanOrEqual(1);
    expect(o.dueSoon).toBeGreaterThanOrEqual(1);
    expect(all.length).toBeGreaterThan(0);
    const ids = ["ath_adam", "ath_zain", "ath_layla", "ath_yousef"] as const;
    const types = new Set<string>();
    for (const id of ids) {
      const g = await reem.athleteGoals(id);
      for (const x of [...g.current, ...g.past]) types.add(x.type);
    }
    expect([...types].sort()).toEqual(["commitment", "milestone", "performance", "skill"]);
  });
});

describe("goals — junior privacy", () => {
  it("strips raw numbers for a family viewer under the card's age, not for the coach", async () => {
    const sara = await as("sara@elite.academy");
    const g = await sara.athleteGoals("ath_adam");
    expect(g.numbersHidden).toBe(true);
    const skill = g.current.find((x) => x.type === "skill")!;
    expect(skill.target.baseline).toBeNull();
    expect(skill.target.target).toBeNull();
    expect(skill.progress.current).toBeNull();
    expect(skill.targetSummary).toBeNull();
    expect(skill.progress.pct).toBeGreaterThan(0);
    const d = await sara.goal(skill.id);
    expect(d.history.every((p) => p.value === null)).toBe(true);

    const omar = await as("omar@elite.academy");
    const coachView = await omar.goal(skill.id);
    expect(coachView.numbersHidden).toBe(false);
    expect(coachView.target.target).toEqual(expect.any(Number));
  });
});

describe("goals — rules", () => {
  it("guardians of under-12s propose, coaches approve up to the limit", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    const sara = await as("sara@elite.academy", c);
    const adam = await sara.athleteGoals("ath_adam");
    expect(adam.can).toEqual({ propose: true, create: false });
    const proposal = adam.current.find((x) => x.status === "proposed")!;
    expect(proposal.role).toBe("guardian");
    expect(
      await code(
        sara.decideGoal({ idempotencyKey: key(), goalId: proposal.id, decision: "approve" }),
      ),
    ).toBe("permission_denied");

    const omar = await as("omar@elite.academy", c);
    expect(
      await code(
        omar.decideGoal({ idempotencyKey: key(), goalId: proposal.id, decision: "decline" }),
      ),
    ).toBe("invalid_argument");
    const approved = await omar.decideGoal({
      idempotencyKey: key(),
      goalId: proposal.id,
      decision: "approve",
    });
    expect(approved.status).toBe("active");
    expect(approved.approvedByName).toBe("Omar Haddad");
    expect((await omar.athleteGoals("ath_adam")).activeCount).toBe(3);

    // At the limit: the coach can't set a fourth; a proposal is still allowed.
    const draft = {
      athleteId: "ath_adam" as const,
      type: "milestone" as const,
      title: "Score from outside the box",
      target: {
        attribute: null,
        metricKey: null,
        unit: null,
        direction: "higher" as const,
        commitment: null,
        baseline: null,
        target: null,
      },
    };
    expect(await code(omar.createGoal({ idempotencyKey: key(), ...draft }))).toBe(
      "failed_precondition",
    );
    await as("sara@elite.academy", c);
    const p = await c.createGoal({ idempotencyKey: key(), ...draft });
    expect(p.status).toBe("proposed");
    await as("omar@elite.academy", c);
    expect(
      await code(c.decideGoal({ idempotencyKey: key(), goalId: p.id, decision: "approve" })),
    ).toBe("failed_precondition");
  });

  it("athletes propose for themselves; a guardian of a 15-year-old can't", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    const zain = await as("zain@student.elite.academy", c);
    const g = await zain.athleteGoals("ath_zain");
    expect(g.can.propose).toBe(true);
    expect(g.numbersHidden).toBe(false);
    const opts = await zain.goalOptions("ath_zain");
    expect(opts.startsAs).toBe("proposed");
    expect(opts.metrics.map((m) => m.key)).toContain("swim_50_free");
    const nadia = await as("nadia@elite.academy");
    expect((await nadia.athleteGoals("ath_zain")).can.propose).toBe(false);
    expect(await code(nadia.goalOptions("ath_zain"))).toBe("permission_denied");
    const hessa = await as("hessa@elite.academy");
    expect(await code(hessa.athleteGoals("ath_zain"))).toBe("not_found");
  });

  it("check-ins auto-achieve a commitment and grant the Goal achieved award", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    await as("reem@elite.academy", c);
    await c.saveGoalSettings({ idempotencyKey: key(), goalLimit: 5 });
    const omar = await as("omar@elite.academy", c);
    const g = await omar.createGoal({
      idempotencyKey: key(),
      athleteId: "ath_adam",
      type: "commitment",
      title: "One extra session",
      target: {
        attribute: null,
        metricKey: null,
        unit: null,
        direction: "higher",
        commitment: "checkins",
        baseline: null,
        target: 1,
      },
      dueDate: dayIso(8),
    });
    expect(g.status).toBe("active");
    const after = await omar.checkInGoal({
      idempotencyKey: key(),
      goalId: g.id,
      date: dayIso(0),
      note: "Stayed after training",
    });
    expect(after.status).toBe("achieved");
    expect(after.timeline.at(-1)?.kind).toBe("achieved");
    const awards = await omar.awards({ athleteId: "ath_adam" });
    expect(awards.some((a) => a.templateName === "Goal achieved")).toBe(true);
  });

  it("milestones need the coach; drop and extend follow the state machine", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    const reem = await as("reem@elite.academy", c);
    const zain = await reem.athleteGoals("ath_zain");
    const attendance = zain.current.find((x) => x.type === "commitment")!;
    expect(
      await code(
        reem.extendGoal({ idempotencyKey: key(), goalId: attendance.id, dueDate: dayIso(1) }),
      ),
    ).toBe("invalid_argument");
    const ext = await reem.extendGoal({
      idempotencyKey: key(),
      goalId: attendance.id,
      dueDate: dayIso(120),
      reason: "Term extended",
    });
    expect(ext.dueDate).toBe(dayIso(120));
    const dropped = await reem.dropGoal({
      idempotencyKey: key(),
      goalId: attendance.id,
      reason: "Injury",
    });
    expect(dropped.status).toBe("dropped");
    expect(
      await code(reem.dropGoal({ idempotencyKey: key(), goalId: attendance.id, reason: "Again" })),
    ).toBe("failed_precondition");

    const other = (await reem.teamGoals()).counts;
    expect(other.dropped).toBeGreaterThanOrEqual(2);
    const m = await reem.createGoal({
      idempotencyKey: key(),
      athleteId: "ath_zain",
      type: "milestone",
      title: "Lead the warm-up",
      target: {
        attribute: null,
        metricKey: null,
        unit: null,
        direction: "higher",
        commitment: null,
        baseline: null,
        target: null,
      },
    });
    expect(m.can.confirmMilestone).toBe(true);
    const done = await reem.confirmMilestone({ idempotencyKey: key(), goalId: m.id });
    expect(done.status).toBe("achieved");
  });

  it("cheers are for guardians; the goal limit is for owners and admins", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: NOW });
    const sara = await as("sara@elite.academy", c);
    const g = (await sara.athleteGoals("ath_adam")).current.find((x) => x.status === "active")!;
    expect(g.can.cheer).toBe(true);
    const d = await sara.cheerGoal({ idempotencyKey: key(), goalId: g.id, message: "Yalla Adam!" });
    expect(d.cheerList[0]?.message).toBe("Yalla Adam!");
    expect(await code(sara.cheerGoal({ idempotencyKey: key(), goalId: g.id, message: " " }))).toBe(
      "invalid_argument",
    );
    const omar = await as("omar@elite.academy");
    expect(await code(omar.cheerGoal({ idempotencyKey: key(), goalId: g.id, message: "Hi" }))).toBe(
      "permission_denied",
    );
    expect((await omar.goalSettings()).canManage).toBe(false);
    expect(await code(omar.saveGoalSettings({ idempotencyKey: key(), goalLimit: 4 }))).toBe(
      "permission_denied",
    );
    const reem = await as("reem@elite.academy");
    expect(await code(reem.saveGoalSettings({ idempotencyKey: key(), goalLimit: 11 }))).toBe(
      "invalid_argument",
    );
    expect((await reem.saveGoalSettings({ idempotencyKey: key(), goalLimit: 4 })).goalLimit).toBe(
      4,
    );
  });

  it("coaches see their teams' proposals to review", async () => {
    const omar = await as("omar@elite.academy");
    const o = await omar.teamGoals({ teamId: "tea_u10" });
    expect(o.proposals.map((x) => x.athleteId)).toContain("ath_adam");
    expect(await code(omar.teamGoals({ teamId: "tea_swim" }))).toBe("not_found");
  });
});
