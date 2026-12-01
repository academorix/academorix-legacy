import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { idem } from "#lib/testing";
import { code, daysAgo, devWorld, seedEnrollment, type DevWorld } from "./test-world";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, queries) must
 * not change, pinned on the hand-written endpoints BEFORE the move and run again after it. This
 * is children's development data (assessments, goals, notes, scouting), so the point is WHO MAY
 * READ WHAT: for the 25 declarable reads (awardTemplates, shareAward, playerCard,
 * athleteAssessments, developmentOverview, cardHistoryOf, athleteGoals, goal, goalOptions,
 * teamGoals, goalSettings, gradings, grading, gradingReadiness, athleteGradings, athleteNotes,
 * coachNotes, pathwayBoard, scoutingOverview, scoutingNotes, testBattery, testSessions,
 * testSession, teamTestBoard, athletePerformance):
 *   - a caller who must not read one is refused with the same code as today (the rule stays in
 *     each body): permission_denied for staff-only reads, not_found for a record outside the
 *     caller's family or teams (no existence leak);
 *   - what a family never sees (assessment notes, coach-only notes) stays hidden;
 *   - an allowed caller's answer has the same top-level keys.
 * Volatile fields (ids, times) are never compared across runs.
 */

const keys = (o: object) => Object.keys(o).sort();

let w: DevWorld;
const id: Record<string, string> = {};

beforeAll(async () => {
  w = await devWorld("devdecl");
  const kid = w.u10.athletes[0]!;
  await development.saveAssessment(
    {
      idempotencyKey: idem(),
      enrollmentId: w.u10.enrollments[0]!,
      values: { pac: 70 },
      note: "Order coach note",
    },
    { authData: w.coach },
  );
  id.session = (
    await development.recordTestResults(
      {
        idempotencyKey: idem(),
        teamId: w.u10.id,
        testedOn: daysAgo(3),
        results: [{ athleteId: kid, testKey: "sprint_20m", value: 3.9 }],
      },
      { authData: w.coach },
    )
  ).session.id;
  id.goal = (
    await development.createGoal(
      {
        idempotencyKey: idem(),
        athleteId: kid,
        type: "milestone",
        title: "Order goal",
        target: {
          attribute: null,
          metricKey: null,
          unit: null,
          direction: "higher",
          commitment: null,
          baseline: null,
          target: null,
        },
      } as never,
      { authData: w.coach },
    )
  ).id;
  const note = (body: string, visibility: string) =>
    development.addCoachNote(
      { idempotencyKey: idem(), athleteId: kid, teamId: w.u10.id, body, visibility },
      { authData: w.coach },
    );
  id.familyNote = (await note("Order family note", "family")).id;
  id.coachOnlyNote = (await note("Order coach-only note", "coach_only")).id;
  await development.addScoutingNote(
    {
      idempotencyKey: idem(),
      subject: { kind: "athlete", athleteId: kid },
      visibility: "coaches",
      rating: 3,
      tags: [],
      body: "Order scouting note",
    },
    { authData: w.coach },
  );
  id.pathway = (
    await development.savePathway(
      {
        idempotencyKey: idem(),
        name: "Order pathway",
        sportKey: "football",
        stages: [
          { key: "dev", label: "Development", teamIds: [w.u10.id], criteria: { minAge: 8 } },
          { key: "elite", label: "Elite", teamIds: [w.u12.id], criteria: {} },
        ],
      },
      { authData: w.owner },
    )
  ).id;
  id.template = (
    await development.saveAwardTemplate(
      {
        idempotencyKey: idem(),
        kind: "player_of_month",
        name: "Order award",
        description: "Monthly award",
        sportKey: null,
        levels: [],
        oncePerPeriod: true,
        certificate: {
          title: "Order award",
          body: "{name} — {award} ({period}), {academy}",
          accent: "gold",
        },
      },
      { authData: w.owner },
    )
  ).id;
  const issue = (athleteId: string) =>
    development.issueAward(
      { idempotencyKey: idem(), templateId: id.template!, athleteId, period: "September 2026" },
      { authData: w.coach },
    );
  // athlete 1 has photo consent (a share is allowed), athlete 0 has none (a share is refused)
  id.awardShared = (await issue(w.u10.athletes[1]!)).id;
  id.awardNoConsent = (await issue(kid)).id;

  // A graded karate team under the branch (root and branch staff cover it, the u10 coaches not).
  id.dojo = newPublicId("team");
  await development.syncTeam({
    tenantId: w.tenantId,
    team: {
      id: id.dojo,
      scopePath: `${w.branchPath}.dojo_decl`,
      name: "Dojo",
      sportKey: "karate",
      ageGroup: "U12",
      level: "development",
      seasonId: null,
      seasonName: null,
      seasonStartsOn: null,
      status: "active",
    },
  });
  id.kenji = newPublicId("athlete");
  const enrollmentId = newPublicId("enrollment");
  await development.syncAthlete({
    tenantId: w.tenantId,
    athlete: {
      id: id.kenji,
      firstName: "Kenji",
      lastName: "Order",
      dateOfBirth: "2015-04-01",
      gender: "male",
      photoConsent: true,
    },
  });
  await seedEnrollment({
    tenantId: w.tenantId,
    enrollment: {
      id: enrollmentId,
      athleteId: id.kenji,
      teamId: id.dojo,
      sportKey: "karate",
      seasonId: null,
      startedOn: "2025-09-01",
      endedOn: null,
    },
  });
  await development.saveAssessment(
    { idempotencyKey: idem(), enrollmentId, values: { belt: "White", stripes: 3 } },
    { authData: w.owner },
  );
  id.grading = (
    await development.createGrading(
      {
        idempotencyKey: idem(),
        teamId: id.dojo,
        title: "Order grading",
        heldOn: daysAgo(0),
        enrollmentIds: [enrollmentId],
      },
      { authData: w.owner },
    )
  ).session.id;
});

describe("the seven staff-only reads: a family member and finance are refused with permission_denied", () => {
  it("awardTemplates, developmentOverview, teamGoals, goalSettings, pathwayBoard, scoutingOverview, scoutingNotes", async () => {
    const refused = (who: DevWorld["owner"]) => {
      const as = { authData: who };
      return Promise.all([
        code(development.awardTemplates(as)),
        code(development.developmentOverview(as)),
        code(development.teamGoals({}, as)),
        code(development.goalSettings(as)),
        code(development.pathwayBoard({ id: id.pathway! }, as)),
        code(development.scoutingOverview(as)),
        code(development.scoutingNotes({ kind: "athlete", id: w.u10.athletes[0]! }, as)),
      ]);
    };
    for (const who of [w.guardian, w.otherGuardian, w.athleteSelf, w.finance])
      expect(await refused(who)).toEqual(Array(7).fill("permission_denied"));
    // every coaching role (a coach of another team included) is let in
    for (const who of [w.owner, w.branchManager, w.headCoach, w.coach, w.otherCoach])
      expect(await refused(who)).toEqual(Array(7).fill("ok"));
  });

  it("their answers carry the same top-level keys", async () => {
    const as = { authData: w.owner };
    expect(keys(await development.awardTemplates(as))).toEqual(["templates"]);
    expect(keys(await development.developmentOverview(as))).toEqual([
      "assessedRecently",
      "assessmentsLast30Days",
      "athletes",
      "categories",
      "recent",
    ]);
    expect(keys(await development.teamGoals({}, as))).toEqual([
      "behind",
      "behindGoals",
      "counts",
      "dueSoon",
      "dueSoonGoals",
      "proposals",
      "recentlyAchieved",
      "settled",
      "team",
    ]);
    expect(keys(await development.goalSettings(as))).toEqual(["canManage", "goalLimit"]);
    expect((await development.goalSettings(as)).canManage).toBe(true);
    expect(keys(await development.pathwayBoard({ id: id.pathway! }, as))).toEqual([
      "canPromote",
      "candidates",
      "pathway",
    ]);
    expect(keys(await development.scoutingOverview(as))).toEqual([
      "can",
      "crm",
      "prospects",
      "recentNotes",
      "watchLists",
    ]);
    expect(
      keys(await development.scoutingNotes({ kind: "athlete", id: w.u10.athletes[0]! }, as)),
    ).toEqual(["notes"]);
    // the saved template and the pathway show
    expect((await development.awardTemplates(as)).templates.map((t) => t.id)).toContain(
      id.template,
    );
    expect(
      (await development.pathwayBoard({ id: id.pathway! }, as)).candidates.length,
    ).toBeGreaterThan(0);
  });

  it("an unknown pathway is not_found; a team goals filter on a team outside the grants too", async () => {
    expect(
      await code(development.pathwayBoard({ id: newPublicId("pathway") }, { authData: w.owner })),
    ).toBe("not_found");
    expect(
      await code(development.teamGoals({ teamId: w.u10.id }, { authData: w.otherCoach })),
    ).toBe("not_found");
  });
});

describe("scouting: private notes stay with their author and the panel", () => {
  it("scoutingOverview and scoutingNotes show a coaches note to a coach and nothing to the family", async () => {
    const q = { kind: "athlete", id: w.u10.athletes[0]! };
    const notes = (await development.scoutingNotes(q, { authData: w.coach })).notes;
    expect(notes.map((n) => n.body)).toEqual(["Order scouting note"]);
    expect(
      (await development.scoutingOverview({ authData: w.coach })).recentNotes.map((n) => n.body),
    ).toContain("Order scouting note");
    // an unknown athlete subject is not_found for a coach
    expect(
      await code(
        development.scoutingNotes(
          { kind: "athlete", id: newPublicId("athlete") },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
  });
});

describe("the athlete reads: not_found outside the family and the team, a family never sees staff notes", () => {
  const strangers = () => [w.otherCoach, w.finance, w.otherGuardian, w.athleteSelf];
  const kid = () => w.u10.athletes[0]!;

  it("playerCard, athleteAssessments, cardHistoryOf, athleteGoals, goal, goalOptions, athleteNotes, athletePerformance", async () => {
    const all = (who: DevWorld["owner"]) => {
      const as = { authData: who };
      return Promise.all([
        code(development.playerCard({ enrollmentId: w.u10.enrollments[0]! }, as)),
        code(development.athleteAssessments({ athleteId: kid() }, as)),
        code(development.cardHistoryOf({ athleteId: kid() }, as)),
        code(development.athleteGoals({ athleteId: kid() }, as)),
        code(development.goal({ goalId: id.goal! }, as)),
        code(development.goalOptions({ athleteId: kid() }, as)),
        code(development.athleteNotes({ athleteId: kid() }, as)),
        code(development.athletePerformance({ athleteId: kid() }, as)),
      ]);
    };
    for (const who of strangers()) expect(await all(who)).toEqual(Array(8).fill("not_found"));
    // the child's own guardian and the team's coaches read them all
    for (const who of [w.guardian, w.owner, w.headCoach, w.coach])
      expect(await all(who)).toEqual(Array(8).fill("ok"));
    // a branch manager reads all but cannot set goals for the athlete (no goal entry)
    expect(await all(w.branchManager)).toEqual([
      "ok",
      "ok",
      "ok",
      "ok",
      "ok",
      "permission_denied",
      "ok",
      "ok",
    ]);
  });

  it("an unknown id is not_found even for root staff", async () => {
    const as = { authData: w.owner };
    const ghost = newPublicId("athlete");
    expect(
      await code(development.playerCard({ enrollmentId: newPublicId("enrollment") }, as)),
    ).toBe("not_found");
    expect(await code(development.athleteAssessments({ athleteId: ghost }, as))).toBe("not_found");
    expect(await code(development.cardHistoryOf({ athleteId: ghost }, as))).toBe("not_found");
    expect(await code(development.athleteGoals({ athleteId: ghost }, as))).toBe("not_found");
    expect(await code(development.goal({ goalId: newPublicId("goal") }, as))).toBe("not_found");
    expect(await code(development.goalOptions({ athleteId: ghost }, as))).toBe("not_found");
    expect(await code(development.athleteNotes({ athleteId: ghost }, as))).toBe("not_found");
    expect(await code(development.athletePerformance({ athleteId: ghost }, as))).toBe("not_found");
    expect(await code(development.athleteGradings({ athleteId: ghost }, as))).toBe("not_found");
  });

  it("assessment notes and coach-only notes never reach the family", async () => {
    const staff = await development.athleteAssessments({ athleteId: kid() }, { authData: w.coach });
    expect(staff.assessments[0]!.note).toBe("Order coach note");
    const family = await development.athleteAssessments(
      { athleteId: kid() },
      { authData: w.guardian },
    );
    expect(family.assessments).toHaveLength(staff.assessments.length);
    expect(family.assessments.every((a) => a.note === null)).toBe(true);
    const sees = (await development.athleteNotes({ athleteId: kid() }, { authData: w.guardian }))
      .items;
    expect(sees.map((n) => n.id)).toContain(id.familyNote);
    expect(sees.map((n) => n.id)).not.toContain(id.coachOnlyNote);
    const coach = await development.athleteNotes({ athleteId: kid() }, { authData: w.coach });
    expect(coach.items.map((n) => n.id)).toEqual(
      expect.arrayContaining([id.familyNote!, id.coachOnlyNote!]),
    );
    expect(coach.canAdd).toBe(true);
    expect(
      (await development.athleteNotes({ athleteId: kid() }, { authData: w.guardian })).canAdd,
    ).toBe(false);
  });

  it("their answers carry the same top-level keys", async () => {
    const as = { authData: w.coach };
    expect(keys(await development.playerCard({ enrollmentId: w.u10.enrollments[0]! }, as))).toEqual(
      [
        "athleteId",
        "athleteName",
        "canAssess",
        "card",
        "enrollmentId",
        "overall",
        "seasonId",
        "seasonName",
        "sportKey",
        "suggested",
        "team",
        "values",
        "version",
      ],
    );
    expect(keys(await development.athleteAssessments({ athleteId: kid() }, as))).toEqual([
      "assessments",
    ]);
    expect(keys(await development.cardHistoryOf({ athleteId: kid() }, as))).toEqual([
      "history",
      "sportKey",
    ]);
    expect(keys(await development.athleteGoals({ athleteId: kid() }, as))).toEqual([
      "activeCount",
      "age",
      "athleteId",
      "athleteName",
      "can",
      "current",
      "limit",
      "numbersHidden",
      "past",
    ]);
    const goal = await development.goal({ goalId: id.goal! }, as);
    expect(goal).toMatchObject({ id: id.goal, title: "Order goal" });
    expect(keys(goal)).toEqual(
      expect.arrayContaining(["checkInList", "cheerList", "history", "timeline"]),
    );
    expect(keys(await development.goalOptions({ athleteId: kid() }, as))).toEqual([
      "athleteId",
      "attributes",
      "commitments",
      "defaultDueDate",
      "metrics",
      "numbersHidden",
      "sport",
      "startsAs",
      "teamId",
    ]);
    expect(keys(await development.athleteNotes({ athleteId: kid() }, as))).toEqual([
      "canAdd",
      "items",
      "nextCursor",
    ]);
    expect(keys(await development.athletePerformance({ athleteId: kid() }, as))).toEqual([
      "age",
      "athleteId",
      "athleteName",
      "gender",
      "personalBests",
      "sports",
      "tests",
    ]);
  });

  it("goalOptions: a guardian of a child under 12 starts a proposal; the coach sets an active goal", async () => {
    const mine = await development.goalOptions({ athleteId: kid() }, { authData: w.guardian });
    const coach = await development.goalOptions({ athleteId: kid() }, { authData: w.coach });
    expect(mine.startsAs).toBe("proposed");
    expect(coach.startsAs).toBe("active");
  });
});

describe("shareAward", () => {
  it("only the athlete's own family and covering staff; a minor without photo consent is refused", async () => {
    const share = (who: DevWorld["owner"], awardId: string) =>
      code(development.shareAward({ awardId }, { authData: who }));
    const a = id.awardShared!;
    expect(await share(w.otherGuardian, a)).toBe("ok");
    for (const who of [w.owner, w.branchManager, w.headCoach, w.coach])
      expect(await share(who, a)).toBe("ok");
    for (const who of [w.guardian, w.otherCoach, w.finance, w.athleteSelf])
      expect(await share(who, a)).toBe("not_found");
    // athlete 0 has no photo consent: whoever may see the award gets failed_precondition
    const n = id.awardNoConsent!;
    for (const who of [w.guardian, w.owner, w.coach])
      expect(await share(who, n)).toBe("failed_precondition");
    expect(await share(w.otherGuardian, n)).toBe("not_found");
    expect(await share(w.owner, newPublicId("award"))).toBe("not_found");
    const ok = await development.shareAward({ awardId: a }, { authData: w.otherGuardian });
    expect(keys(ok)).toEqual(["certificate", "text"]);
    expect(ok.certificate.recipientName).toBe("Kid1");
    expect(ok.text).not.toContain("Family1");
  });
});

describe("coachNotes: the feed holds only the notes of teams the caller covers", () => {
  it("lists for coaches, an empty feed for everyone else, not_found for a team outside the grants", async () => {
    const mine = await development.coachNotes({}, { authData: w.coach });
    expect(keys(mine)).toEqual(["canAdd", "items", "nextCursor"]);
    expect(mine.items.map((n) => n.id)).toEqual(
      expect.arrayContaining([id.familyNote!, id.coachOnlyNote!]),
    );
    expect(mine.canAdd).toBe(true);
    for (const who of [w.otherCoach, w.finance, w.guardian, w.otherGuardian, w.athleteSelf]) {
      const feed = await development.coachNotes({}, { authData: who });
      expect(feed.items.map((n) => n.id)).not.toContain(id.coachOnlyNote);
      expect(feed.items.map((n) => n.id)).not.toContain(id.familyNote);
      // only a coach covering some team can add a note (the other team's coach, on theirs)
      expect(feed.canAdd).toBe(who === w.otherCoach);
    }
    expect(
      await code(development.coachNotes({ teamId: w.u10.id }, { authData: w.otherCoach })),
    ).toBe("not_found");
    expect(await code(development.coachNotes({ teamId: w.u10.id }, { authData: w.guardian }))).toBe(
      "not_found",
    );
  });
});

describe("the team test reads: not_found for anyone who does not cover the team", () => {
  it("testBattery, teamTestBoard, testSession", async () => {
    const all = (who: DevWorld["owner"]) => {
      const as = { authData: who };
      return Promise.all([
        code(development.testBattery({ teamId: w.u10.id }, as)),
        code(development.teamTestBoard({ teamId: w.u10.id }, as)),
        code(development.testSession({ id: id.session! }, as)),
      ]);
    };
    for (const who of [w.otherCoach, w.finance, w.guardian, w.otherGuardian, w.athleteSelf])
      expect(await all(who)).toEqual(Array(3).fill("not_found"));
    for (const who of [w.owner, w.branchManager, w.headCoach, w.coach])
      expect(await all(who)).toEqual(Array(3).fill("ok"));
    expect(
      await code(
        development.testSession({ id: newPublicId("testSession") }, { authData: w.owner }),
      ),
    ).toBe("not_found");
  });

  it("testSessions is a filtered list: coaches see the session, the family and other teams' coaches do not", async () => {
    const seen = async (who: DevWorld["owner"]) =>
      (await development.testSessions({}, { authData: who })).sessions.map((s) => s.id);
    for (const who of [w.owner, w.branchManager, w.headCoach, w.coach])
      expect(await seen(who)).toContain(id.session);
    for (const who of [w.otherCoach, w.finance, w.guardian, w.otherGuardian, w.athleteSelf])
      expect(await seen(who)).not.toContain(id.session);
  });

  it("their answers carry the same top-level keys", async () => {
    const as = { authData: w.coach };
    expect(keys(await development.testBattery({ teamId: w.u10.id }, as))).toEqual([
      "age",
      "team",
      "tests",
    ]);
    expect(keys(await development.teamTestBoard({ teamId: w.u10.id }, as))).toEqual([
      "rows",
      "team",
      "tests",
    ]);
    expect(keys(await development.testSessions({}, as))).toEqual(["sessions"]);
    expect(keys(await development.testSession({ id: id.session! }, as))).toEqual([
      "athletes",
      "canRecord",
      "id",
      "personalBests",
      "recordedByName",
      "resultCount",
      "results",
      "roster",
      "team",
      "testKeys",
      "testedOn",
      "tests",
      "title",
    ]);
  });
});

describe("the grading reads: root and branch staff only; the family and the u10 coaches see nothing", () => {
  it("grading, gradingReadiness, athleteGradings are not_found outside the dojo's cover", async () => {
    const all = (who: DevWorld["owner"]) => {
      const as = { authData: who };
      return Promise.all([
        code(development.grading({ id: id.grading! }, as)),
        code(development.gradingReadiness({ teamId: id.dojo! }, as)),
        code(development.athleteGradings({ athleteId: id.kenji! }, as)),
      ]);
    };
    for (const who of [
      w.headCoach,
      w.coach,
      w.otherCoach,
      w.finance,
      w.guardian,
      w.otherGuardian,
      w.athleteSelf,
    ])
      expect(await all(who)).toEqual(Array(3).fill("not_found"));
    for (const who of [w.owner, w.branchManager])
      expect(await all(who)).toEqual(Array(3).fill("ok"));
    expect(
      await code(development.grading({ id: newPublicId("gradingSession") }, { authData: w.owner })),
    ).toBe("not_found");
    expect(
      await code(
        development.gradingReadiness({ teamId: newPublicId("team") }, { authData: w.owner }),
      ),
    ).toBe("not_found");
  });

  it("gradings is a filtered list: only the covering staff see the session", async () => {
    const seen = async (who: DevWorld["owner"]) =>
      (await development.gradings({}, { authData: who })).sessions.map((s) => s.id);
    for (const who of [w.owner, w.branchManager]) expect(await seen(who)).toContain(id.grading);
    for (const who of [
      w.headCoach,
      w.coach,
      w.otherCoach,
      w.finance,
      w.guardian,
      w.otherGuardian,
      w.athleteSelf,
    ])
      expect(await seen(who)).toEqual([]);
  });

  it("their answers carry the same top-level keys", async () => {
    const as = { authData: w.owner };
    expect(keys(await development.gradings({}, as))).toEqual(["sessions"]);
    const detail = await development.grading({ id: id.grading! }, as);
    expect(keys(detail)).toEqual(["candidates", "ladder", "session"]);
    expect(detail.candidates).toHaveLength(1);
    const readiness = await development.gradingReadiness({ teamId: id.dojo! }, as);
    expect(keys(readiness)).toEqual(["ladder", "students", "teamId"]);
    expect(readiness.students).toHaveLength(1);
    expect(keys(await development.athleteGradings({ athleteId: id.kenji! }, as))).toEqual([
      "entries",
    ]);
  });
});
