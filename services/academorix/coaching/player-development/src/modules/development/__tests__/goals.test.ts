import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { runGoalsFor, seedGoalsFor } from "../actions/api-goals.action";
import {
  code,
  daysAgo,
  devWorld,
  type DevWorld,
  seedGuardian,
} from "../../../__tests__/test-world";

/*
 * Goals against the real handlers, RLS and iam grants — the rules of
 * the retired fixture adapter's goals tests: coaches set, athletes / guardians of under-12s
 * propose, approval at the limit, auto-achievement from check-ins / results / assessments,
 * junior privacy, the daily job.
 */

const EMPTY = {
  attribute: null,
  metricKey: null,
  unit: null,
  direction: "higher",
  commitment: null,
  baseline: null,
  target: null,
};
const daysAhead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let w: DevWorld;
beforeAll(async () => {
  w = await devWorld("goals");
  // The U10 team's coaches, as tenancy.team-changed would send them (goal-proposed audience).
  await development.syncTeam({
    tenantId: w.tenantId,
    team: {
      id: w.u10.id,
      scopePath: w.u10.path,
      name: "U10 Boys",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      seasonId: null,
      seasonName: "2026/27",
      seasonStartsOn: "2026-09-01",
      seasonEndsOn: daysAhead(200),
      status: "active",
      coachUserIds: [w.coach.userID, w.headCoach.userID],
    },
  });
});

const create = (who: DevWorld["owner"], input: Record<string, unknown>) =>
  development.createGoal(
    {
      idempotencyKey: idem(),
      athleteId: w.u10.athletes[0]!,
      type: "milestone",
      title: "A goal",
      target: EMPTY,
      ...input,
    } as never,
    { authData: who },
  );

describe("goals: who sets them", () => {
  it("coaches create active goals; guardians of under-12s propose; the coach decides", async () => {
    const g = await create(w.coach, { title: "Score from a corner" });
    expect(g.status).toBe("active");
    expect(g.role).toBe("coach");
    expect(g.dueDate).toBe(daysAhead(200));

    const p = await create(w.guardian, { title: "Juggle 20 times" });
    expect(p.status).toBe("proposed");
    expect(p.role).toBe("guardian");
    expect(
      await code(
        development.decideGoal(
          { idempotencyKey: idem(), goalId: p.id, decision: "approve" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        development.decideGoal(
          { idempotencyKey: idem(), goalId: p.id, decision: "decline" },
          { authData: w.coach },
        ),
      ),
    ).toBe("invalid_argument");
    const ok = await development.decideGoal(
      { idempotencyKey: idem(), goalId: p.id, decision: "approve" },
      { authData: w.headCoach },
    );
    expect(ok.status).toBe("active");
    expect(ok.approvedByName).toBe("Omar Head");
    expect(ok.timeline.map((e) => e.kind)).toEqual(["proposed", "approved"]);
  });

  it("the athlete proposes for themself; others' coaches and non-staff see nothing", async () => {
    const self = w.u12.athletes[1]!;
    const p = await create(w.athleteSelf, { athleteId: self, title: "Play a full match" });
    expect(p.status).toBe("proposed");
    expect(
      await code(
        development.decideGoal(
          { idempotencyKey: idem(), goalId: p.id, decision: "decline" },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    const d = await development.decideGoal(
      { idempotencyKey: idem(), goalId: p.id, decision: "decline", reason: "Pick a skill first" },
      { authData: w.otherCoach },
    );
    expect(d.status).toBe("declined");
    expect(d.reason).toBe("Pick a skill first");
    expect(await code(development.athleteGoals({ athleteId: self }, { authData: w.finance }))).toBe(
      "not_found",
    );
    expect(
      await code(development.athleteGoals({ athleteId: self }, { authData: w.guardian })),
    ).toBe("not_found");
  });

  it("a guardian of a 15-year-old can't propose (only the athlete does)", async () => {
    const teen = w.u12.athletes[0]!;
    await development.syncAthlete({
      tenantId: w.tenantId,
      athlete: {
        id: teen,
        firstName: "Teen",
        lastName: "Family0",
        dateOfBirth: `${new Date().getUTCFullYear() - 15}-01-15`,
        gender: "female",
        photoConsent: true,
      },
    });
    const parent = authAs({
      tenantID: w.tenantId,
      grants: [grant("guardian", w.rootPath)],
      name: "Nadia Parent",
    });
    await seedGuardian({
      tenantId: w.tenantId,
      userId: parent.userID,
      athleteId: teen,
      linked: true,
    });
    const g = await development.athleteGoals({ athleteId: teen }, { authData: parent });
    expect(g.can.propose).toBe(false);
    expect(await code(create(parent, { athleteId: teen, title: "Swim 50m" }))).toBe(
      "permission_denied",
    );
  });

  it("the active-goal limit blocks approval and coach goals, not proposals", async () => {
    const athleteId = w.u10.athletes[2]!;
    await development.saveGoalSettings(
      { idempotencyKey: idem(), goalLimit: 1 },
      { authData: w.owner },
    );
    try {
      await create(w.coach, { athleteId, title: "One" });
      expect(await code(create(w.coach, { athleteId, title: "Two" }))).toBe("failed_precondition");
      expect(
        await code(
          development.saveGoalSettings(
            { idempotencyKey: idem(), goalLimit: 2 },
            { authData: w.coach },
          ),
        ),
      ).toBe("permission_denied");
      expect(
        await code(
          development.saveGoalSettings(
            { idempotencyKey: idem(), goalLimit: 11 },
            { authData: w.owner },
          ),
        ),
      ).toBe("invalid_argument");
    } finally {
      await development.saveGoalSettings(
        { idempotencyKey: idem(), goalLimit: 3 },
        { authData: w.owner },
      );
    }
    expect((await development.goalSettings({ authData: w.owner })).goalLimit).toBe(3);
  });
});

describe("goals: automatic achievement", () => {
  it("a check-in completes a check-in commitment and grants the Goal achieved award", async () => {
    const athleteId = w.u10.athletes[1]!;
    const g = await create(w.coach, {
      athleteId,
      type: "commitment",
      title: "One extra session",
      target: { ...EMPTY, commitment: "checkins", target: 1 },
      dueDate: daysAhead(8),
    });
    const after = await development.checkInGoal(
      { idempotencyKey: idem(), goalId: g.id, date: daysAhead(0), note: "Stayed late" },
      { authData: w.coach },
    );
    expect(after.status).toBe("achieved");
    expect(after.timeline.at(-1)?.kind).toBe("achieved");
    const awards = await development.awards({ athleteId }, { authData: w.owner });
    expect(awards.awards.some((a) => a.templateName === "Goal achieved")).toBe(true);
  });

  it("a test result meets a performance goal; an assessment meets a skill goal", async () => {
    const athleteId = w.u10.athletes[3]!;
    const perf = await create(w.coach, {
      athleteId,
      type: "performance",
      title: "Quicker sprint",
      target: { ...EMPTY, metricKey: "sprint_20m", baseline: 4.2, target: 3.9 },
    });
    expect(perf.target.direction).toBe("lower");
    await development.recordTestResults(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        testedOn: daysAgo(0),
        results: [{ athleteId, testKey: "sprint_20m", value: 3.85 }],
      },
      { authData: w.coach },
    );
    expect((await development.goal({ goalId: perf.id }, { authData: w.coach })).status).toBe(
      "achieved",
    );

    const skill = await create(w.coach, {
      athleteId,
      type: "skill",
      title: "Sharper passing",
      target: { ...EMPTY, attribute: "pas", baseline: 50, target: 60 },
    });
    await development.saveAssessment(
      { idempotencyKey: idem(), enrollmentId: w.u10.enrollments[3]!, values: { pas: 58 } },
      { authData: w.coach },
    );
    expect((await development.goal({ goalId: skill.id }, { authData: w.coach })).status).toBe(
      "active",
    );
    await development.saveAssessment(
      { idempotencyKey: idem(), enrollmentId: w.u10.enrollments[3]!, values: { pas: 61 } },
      { authData: w.coach },
    );
    const done = await development.goal({ goalId: skill.id }, { authData: w.coach });
    expect(done.status).toBe("achieved");
    expect(done.history.filter((h) => h.source === "assessment").map((h) => h.value)).toEqual([
      58, 61,
    ]);
  });

  it("a wearable session meets a wearable performance goal, once per session", async () => {
    const athleteId = w.u10.athletes[3]!;
    const session = (startsAt: string, maxSprintSpeedMps: number) => ({
      startsAt,
      durationS: 3600,
      playingTimeS: 3000,
      maxSprintSpeedMps,
      accelerationS: null,
      shotCount: 0,
      maxShotSpeedMps: null,
    });
    const ingest = (recent: ReturnType<typeof session>[]) =>
      development.ingestWearableSession({
        version: 1,
        dedupeKey: idem(),
        tenantId: w.tenantId,
        athleteId,
        wearableSessionId: idem(),
        provider: "footbar",
        sportKey: "football",
        activity: "training",
        matchedEventId: null,
        matchedTeamId: w.u10.id,
        recent,
        occurredAt: new Date().toISOString(),
      });
    const first = session(new Date(Date.now() - 3_600_000).toISOString(), 7.5); // 27 km/h
    await ingest([first]);
    const options = await development.goalOptions({ athleteId }, { authData: w.coach });
    expect(options.metrics.find((m) => m.key === "wearable.top_sprint_speed")?.latest).toBe(27);

    const g = await create(w.coach, {
      athleteId,
      type: "performance",
      title: "Faster on the pitch",
      target: { ...EMPTY, metricKey: "wearable.top_sprint_speed", target: 29 },
    });
    expect(g.target.baseline).toBe(27);
    // The newest session first, the older one again (an overlapping `recent` window).
    const latest = session(new Date().toISOString(), 8.2); // 29.5 km/h
    await ingest([latest, first]);
    await ingest([latest, first]);
    const done = await development.goal({ goalId: g.id }, { authData: w.coach });
    expect(done.status).toBe("achieved");
    expect(done.history.filter((h) => h.source === "test").length).toBeLessThanOrEqual(2);
  });

  it("milestones need the coach; the daily job misses unmet goals past their date", async () => {
    const athleteId = w.swim.athletes[0]!;
    const m = await create(w.owner, { athleteId, title: "Swim at the gala" });
    expect(
      await code(
        development.confirmMilestone(
          { idempotencyKey: idem(), goalId: m.id },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    const done = await development.confirmMilestone(
      { idempotencyKey: idem(), goalId: m.id },
      { authData: w.owner },
    );
    expect(done.status).toBe("achieved");

    const late = await create(w.owner, {
      athleteId,
      type: "skill",
      title: "Faster turns",
      target: { ...EMPTY, attribute: "free50", baseline: 40, target: 35 },
    }).catch(() => null);
    const g = late ?? (await create(w.owner, { athleteId, title: "Lead the warm-up" }));
    const r = await runGoalsFor(w.tenantId, new Date(Date.now() + 400 * 86_400_000));
    expect(r.missed).toBeGreaterThanOrEqual(1);
    const missed = await development.goal({ goalId: g.id }, { authData: w.owner });
    expect(missed.status).toBe("missed");
    const extended = await development.extendGoal(
      { idempotencyKey: idem(), goalId: g.id, dueDate: daysAhead(300), reason: "Injury" },
      { authData: w.owner },
    );
    expect(extended.status).toBe("active");
    const dropped = await development.dropGoal(
      { idempotencyKey: idem(), goalId: g.id, reason: "Changed focus" },
      { authData: w.owner },
    );
    expect(dropped.status).toBe("dropped");
  });
});

describe("goals: junior privacy, cheers, team overview", () => {
  it("strips raw numbers for family viewers under the card's age, not for coaches", async () => {
    const athleteId = w.u10.athletes[0]!;
    // The card setting lives in card_settings; goals read the same row.
    await development.savePlayerCardSettings(
      { idempotencyKey: idem(), settings: { hideNumbersUnderAge: 10 } },
      { authData: w.owner },
    );
    // Saving the goal limit afterwards leaves the card setting alone.
    await development.saveGoalSettings(
      { idempotencyKey: idem(), goalLimit: 3 },
      { authData: w.owner },
    );
    expect((await development.playerCardSettings({ authData: w.owner })).settings).toEqual({
      hideNumbersUnderAge: 10,
    });
    const g = await create(w.coach, {
      athleteId,
      type: "skill",
      title: "Better dribbling",
      target: { ...EMPTY, attribute: "dri", baseline: 50, target: 60 },
    });
    const family = await development.goal({ goalId: g.id }, { authData: w.guardian });
    expect(family.numbersHidden).toBe(true);
    expect(family.target.baseline).toBeNull();
    expect(family.target.target).toBeNull();
    expect(family.progress.current).toBeNull();
    expect(family.targetSummary).toBeNull();
    expect(family.history.every((p) => p.value === null)).toBe(true);
    const list = await development.athleteGoals({ athleteId }, { authData: w.guardian });
    expect(list.numbersHidden).toBe(true);
    expect(list.can.propose).toBe(true);
    const coach = await development.goal({ goalId: g.id }, { authData: w.coach });
    expect(coach.numbersHidden).toBe(false);
    expect(coach.target.target).toBe(60);

    const cheered = await development.cheerGoal(
      { idempotencyKey: idem(), goalId: g.id, message: "Yalla!" },
      { authData: w.guardian },
    );
    expect(cheered.cheerList[0]?.message).toBe("Yalla!");
    expect(
      await code(
        development.cheerGoal(
          { idempotencyKey: idem(), goalId: g.id, message: " " },
          { authData: w.guardian },
        ),
      ),
    ).toBe("invalid_argument");
    expect((await development.goalSettings({ authData: w.coach })).canManage).toBe(false);
    expect(
      await code(
        development.cheerGoal(
          { idempotencyKey: idem(), goalId: g.id, message: "Hi" },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("the team overview shows proposals to review, for the team's coaches only", async () => {
    await create(w.guardian, { title: "Kick with the left foot" });
    const o = await development.teamGoals({ teamId: w.u10.id }, { authData: w.coach });
    expect(o.proposals.length).toBeGreaterThanOrEqual(1);
    expect(o.counts.active).toBeGreaterThanOrEqual(1);
    expect(
      await code(development.teamGoals({ teamId: w.u10.id }, { authData: w.otherCoach })),
    ).toBe("not_found");
    expect(await code(development.teamGoals({}, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });
});

describe("goals: the dev seed", () => {
  it("gives 6–10 athletes goals across every type and state, once", async () => {
    const s = await devWorld("gseed");
    const n = await seedGoalsFor(s.tenantId);
    expect(n).toBeGreaterThanOrEqual(8);
    expect(await seedGoalsFor(s.tenantId)).toBe(-1);
    const o = await development.teamGoals({}, { authData: s.owner });
    expect(o.counts.proposed).toBeGreaterThanOrEqual(1);
    expect(o.counts.achieved).toBeGreaterThanOrEqual(1);
    expect(o.counts.active).toBeGreaterThanOrEqual(3);
    expect(o.behind).toBeGreaterThanOrEqual(1);
    const types = new Set<string>();
    for (const id of [...s.u10.athletes, ...s.u12.athletes, ...s.swim.athletes]) {
      const g = await development.athleteGoals({ athleteId: id }, { authData: s.owner });
      for (const x of [...g.current, ...g.past]) types.add(x.type);
    }
    expect([...types].sort()).toEqual(["commitment", "milestone", "performance", "skill"]);
  });
});
