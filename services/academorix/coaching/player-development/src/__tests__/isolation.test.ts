import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";
import {
  AwardRow,
  CardPhotoRow,
  CardRow,
  GoalCheckInRow,
  GoalRow,
  GradingSessionRow,
  ScoutingNoteRow,
  ShareRow,
  SpecialCardRow,
  TestResultRow,
} from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { code, daysAgo, devWorld, seedEnrollment, type DevWorld } from "./test-world";

let A: DevWorld;
let B: DevWorld;
let sessionA: string;
let noteSubject: { kind: string; id: string };
let goalA: string;
let shareTokenA: string;

/** A real, clean `goal_photo` upload by `by` in `tenantId` (files checks purpose, uploader, scan). */
async function cleanGoalPhoto(by: AuthData, tenantId: string): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "goal_photo",
      name: "drill.png",
      mime: "image/png",
      sizeBytes: 5,
    },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId,
    fileId: up.file.id,
    purpose: "goal_photo",
    ownerId: null,
    mime: "image/png",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

const CHECK_INS = {
  attribute: null,
  metricKey: null,
  unit: null,
  direction: "higher",
  commitment: "checkins",
  baseline: null,
  target: 5,
};

beforeAll(async () => {
  A = await devWorld("isoa");
  B = await devWorld("isob");
  sessionA = (
    await development.recordTestResults(
      {
        idempotencyKey: idem(),
        teamId: A.u10.id,
        testedOn: daysAgo(3),
        results: [{ athleteId: A.u10.athletes[0]!, testKey: "sprint_20m", value: 3.9 }],
      },
      { authData: A.coach },
    )
  ).session.id;
  await development.saveAssessment(
    { idempotencyKey: idem(), enrollmentId: A.u10.enrollments[0]!, values: { pac: 70 } },
    { authData: A.coach },
  );
  await development.addScoutingNote(
    {
      idempotencyKey: idem(),
      subject: { kind: "athlete", athleteId: A.u10.athletes[0]! },
      visibility: "coaches",
      rating: 3,
      tags: [],
      body: "Tenant A note",
    },
    { authData: A.coach },
  );
  noteSubject = { kind: "athlete", id: A.u10.athletes[0]! };
  goalA = (
    await development.createGoal(
      {
        idempotencyKey: idem(),
        athleteId: A.u10.athletes[0]!,
        type: "milestone",
        title: "Tenant A goal",
        target: {
          attribute: null,
          metricKey: null,
          unit: null,
          direction: "higher",
          commitment: null,
          baseline: null,
          target: null,
        },
      },
      { authData: A.coach },
    )
  ).id;
  // A share link in tenant A (a guardian of a consented child shares the card).
  await development.saveAssessment(
    { idempotencyKey: idem(), enrollmentId: A.u10.enrollments[1]!, values: { pac: 71 } },
    { authData: A.coach },
  );
  shareTokenA = (
    await development.createShareLink(
      {
        idempotencyKey: idem(),
        kind: "card",
        athleteId: A.u10.athletes[1]!,
        sportKey: "football",
        locale: "en",
      },
      { authData: A.otherGuardian },
    )
  ).token;
});

describe("development isolation", () => {
  it("list: tenant B sees none of A's sessions, suggestions, notes or awards", async () => {
    const s = await development.testSessions({}, { authData: B.owner });
    expect(s.sessions.map((x) => x.id)).not.toContain(sessionA);
    const n = await development.scoutingOverview({ authData: B.headCoach });
    expect(n.recentNotes.map((x) => x.body)).not.toContain("Tenant A note");
    expect((await development.awards({}, { authData: B.owner })).awards).toEqual([]);
  });

  it("get / update / delete: B on A's records is not_found", async () => {
    expect(await code(development.testSession({ id: sessionA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        development.playerCard({ enrollmentId: A.u10.enrollments[0]! }, { authData: B.owner }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.saveAssessment(
          { idempotencyKey: idem(), enrollmentId: A.u10.enrollments[0]!, values: { pac: 10 } },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.athletePerformance({ athleteId: A.u10.athletes[0]! }, { authData: B.owner }),
      ),
    ).toBe("not_found");
    expect(await code(development.scoutingNotes(noteSubject, { authData: B.headCoach }))).toBe(
      "not_found",
    );
    expect(
      await code(
        development.recordTestResults(
          {
            idempotencyKey: idem(),
            teamId: A.u10.id,
            testedOn: daysAgo(1),
            results: [{ athleteId: A.u10.athletes[0]!, testKey: "sprint_20m", value: 3.9 }],
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("goals: tenant B gets zero rows / not_found on A's goals (list, get, update, delete)", async () => {
    const o = await development.teamGoals({}, { authData: B.owner });
    expect([...o.proposals, ...o.behindGoals, ...o.dueSoonGoals].map((g) => g.id)).not.toContain(
      goalA,
    );
    expect(Object.values(o.counts).reduce((n, c) => n + c, 0)).toBe(0);
    expect(await code(development.goal({ goalId: goalA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        development.athleteGoals({ athleteId: A.u10.athletes[0]! }, { authData: B.owner }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.extendGoal(
          { idempotencyKey: idem(), goalId: goalA, dueDate: "2099-01-01" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.dropGoal(
          { idempotencyKey: idem(), goalId: goalA, reason: "x" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.checkInGoal(
          { idempotencyKey: idem(), goalId: goalA, date: daysAgo(0), note: "x" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    // A's own coach still sees it (the miss above is isolation, not a broken goal).
    expect((await development.goal({ goalId: goalA }, { authData: A.coach })).title).toBe(
      "Tenant A goal",
    );
  });

  it("goal check-in photos (row 2.33): no photo crosses tenants; B never sees A's", async () => {
    // A consented athlete in each tenant (index 1; index 0 has no photo consent).
    const goal = (w: DevWorld, who: AuthData) =>
      development.createGoal(
        {
          idempotencyKey: idem(),
          athleteId: w.u10.athletes[1]!,
          type: "commitment",
          title: "Extra touches",
          target: CHECK_INS,
        } as never,
        { authData: who },
      );
    const goalOfA = (await goal(A, A.coach)).id;
    const goalOfB = (await goal(B, B.owner)).id;
    const photoA = await cleanGoalPhoto(A.coach, A.tenantId);
    const photoB = await cleanGoalPhoto(B.owner, B.tenantId);

    // B can't check in on A's goal, not even with B's own photo.
    expect(
      await code(
        development.checkInGoal(
          { idempotencyKey: idem(), goalId: goalOfA, date: daysAgo(0), photoFileIds: [photoB] },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    // B can't attach A's photo to B's own goal: files answers nothing for it in B.
    expect(
      await code(
        development.checkInGoal(
          { idempotencyKey: idem(), goalId: goalOfB, date: daysAgo(0), photoFileIds: [photoA] },
          { authData: B.owner },
        ),
      ),
    ).toBe("invalid_argument");

    // A's coach attaches A's photo; A sees it signed, B still can't open the goal.
    const after = await development.checkInGoal(
      { idempotencyKey: idem(), goalId: goalOfA, date: daysAgo(0), photoFileIds: [photoA] },
      { authData: A.coach },
    );
    expect(after.checkInList[0]?.photos.map((p) => p.fileId)).toEqual([photoA]);
    expect(after.checkInList[0]?.photos[0]?.url).toBeTruthy();
    expect(await code(development.goal({ goalId: goalOfA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    // The photo belongs to A's check-in now: B's direct download misses it too.
    expect(await code(files.downloadUrl({ fileId: photoA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    // The row is A's: RLS keeps it out of B's tenant.
    const orm = await getOrm();
    const inB = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.count(GoalCheckInRow, { photoFileIds: { $overlap: [photoA] } }),
    );
    expect(inB).toBe(0);
  });

  it("share links: tenant B can't create for or revoke A's; the public page still resolves", async () => {
    expect(
      await code(
        development.createShareLink(
          {
            idempotencyKey: idem(),
            kind: "card",
            athleteId: A.u10.athletes[1]!,
            sportKey: "football",
            locale: "en",
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.revokeShareLink(
          { idempotencyKey: idem(), token: shareTokenA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect((await development.publicShare({ token: shareTokenA })).snapshot?.displayName).toBe(
      "Kid1 F.",
    );
  });

  it("player card extras: B on A's athlete is not_found; settings stay per tenant", async () => {
    await development.savePlayerCardSettings(
      { idempotencyKey: idem(), settings: { hideNumbersUnderAge: 12 } },
      { authData: A.owner },
    );
    expect((await development.playerCardSettings({ authData: B.owner })).settings).toEqual({
      hideNumbersUnderAge: null,
    });
    const kid = A.u10.athletes[1]!;
    expect(
      await code(development.playerCardExtras({ athleteId: kid }, { authData: B.owner })),
    ).toBe("not_found");
    expect(
      await code(
        development.awardSpecialCard(
          {
            idempotencyKey: idem(),
            athleteId: kid,
            sportKey: "football",
            kind: "graduate",
            title: null,
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        development.setCardPhoto(
          { idempotencyKey: idem(), athleteId: kid, photoUri: null, cutoutUri: null },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("events: a wearable payload for tenant B never touches A's athlete", async () => {
    const r = await development.ingestWearableSession({
      version: 1,
      dedupeKey: "iso-wrs",
      tenantId: B.tenantId,
      athleteId: A.u10.athletes[0]!,
      wearableSessionId: "wrs_iso",
      provider: "footbar",
      sportKey: "football",
      activity: "match",
      matchedEventId: null,
      matchedTeamId: null,
      recent: [1, 2, 3].map(() => ({
        startsAt: new Date().toISOString(),
        durationS: 3600,
        playingTimeS: 3000,
        maxSprintSpeedMps: 9,
        accelerationS: 2.5,
        shotCount: 5,
        maxShotSpeedMps: 25,
      })),
      occurredAt: new Date().toISOString(),
    });
    expect(r.queued).toBe(0);
    const a = await development.pbSuggestions(
      { athleteId: A.u10.athletes[0]! },
      { authData: A.owner },
    );
    expect(a.suggestions.filter((x) => x.source === "wearable")).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    for (const t of [
      "dev_teams",
      "dev_athletes",
      "cards",
      "assessments",
      "test_results",
      "scouting_notes",
      "goals",
      "goal_check_ins",
      "goal_cheers",
      "coach_notes",
      "dev_settings",
      "card_settings",
      "shares",
      "special_cards",
      "card_photos",
      "athlete_match_stats",
      "athlete_season_stats",
      "milestone_awards",
      "grading_sessions",
      "grading_candidates",
    ])
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(CardRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(TestResultRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(ScoutingNoteRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(AwardRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(GoalRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(ShareRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(SpecialCardRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(CardPhotoRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(GradingSessionRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});

describe("grading isolation (row 2.34)", () => {
  let gradingA: string;
  let candidateA: string;
  let dojoA: string;
  let kenjiA: string;
  beforeAll(async () => {
    // A graded team in tenant A: one karate student ready for the next belt.
    dojoA = newPublicId("team");
    await development.syncTeam({
      tenantId: A.tenantId,
      team: {
        id: dojoA,
        scopePath: `${A.branchPath}.dojo_iso`,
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
    const athleteId = newPublicId("athlete");
    kenjiA = athleteId;
    const enrollmentId = newPublicId("enrollment");
    await development.syncAthlete({
      tenantId: A.tenantId,
      athlete: {
        id: athleteId,
        firstName: "Kenji",
        lastName: "Tenant",
        dateOfBirth: "2015-04-01",
        gender: "male",
        photoConsent: true,
      },
    });
    await seedEnrollment({
      tenantId: A.tenantId,
      enrollment: {
        id: enrollmentId,
        athleteId,
        teamId: dojoA,
        sportKey: "karate",
        seasonId: null,
        startedOn: "2025-09-01",
        endedOn: null,
      },
    });
    await development.saveAssessment(
      { idempotencyKey: idem(), enrollmentId, values: { belt: "White", stripes: 3 } },
      { authData: A.owner },
    );
    const d = await development.createGrading(
      {
        idempotencyKey: idem(),
        teamId: dojoA,
        title: "A grading",
        heldOn: daysAgo(0),
        enrollmentIds: [enrollmentId],
      },
      { authData: A.owner },
    );
    gradingA = d.session.id;
    candidateA = d.candidates[0]!.id;
  });

  it("B lists none of A's gradings; get, readiness and writes are not_found", async () => {
    expect((await development.gradings({}, { authData: B.owner })).sessions).toEqual([]);
    expect(await code(development.grading({ id: gradingA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(await code(development.gradingReadiness({ teamId: dojoA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        development.recordGradingResult(
          { idempotencyKey: idem(), id: gradingA, candidateId: candidateA, outcome: "passed" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    // A's grading is untouched.
    const still = await development.grading({ id: gradingA }, { authData: A.owner });
    expect(still.candidates[0]!.outcome).toBe("pending");
  });

  it("an athlete's gradings: unknown or other-tenant athletes are not_found for every role", async () => {
    // The athlete's own academy reads them.
    expect(
      await code(development.athleteGradings({ athleteId: kenjiA }, { authData: A.owner })),
    ).toBe("ok");
    // Tenant B, any role (the root-granted owner and finance included): not_found, never [].
    for (const who of [B.owner, B.branchManager, B.headCoach, B.coach, B.finance, B.guardian]) {
      expect(
        await code(development.athleteGradings({ athleteId: kenjiA }, { authData: who })),
      ).toBe("not_found");
      expect(
        await code(development.awards({ athleteId: kenjiA as never }, { authData: who })),
      ).toBe("not_found");
    }
    // The suggestion queues filtered by A's athlete: not_found for B's staff, never [].
    for (const who of [B.owner, B.headCoach, B.coach]) {
      expect(
        await code(development.pbSuggestions({ athleteId: kenjiA as never }, { authData: who })),
      ).toBe("not_found");
      expect(
        await code(
          development.wearableSuggestions({ athleteId: kenjiA as never }, { authData: who }),
        ),
      ).toBe("not_found");
    }
    // A team coach (no root grant) reads an empty list for an athlete on their team with no
    // awards: visible, so never not_found.
    expect(
      (await development.awards({ athleteId: A.u10.athletes[1]! as never }, { authData: A.coach }))
        .awards,
    ).toEqual([]);
    // An id that exists nowhere: not_found for A's root staff as well.
    const ghost = newPublicId("athlete");
    for (const who of [A.owner, A.finance, A.coach]) {
      expect(await code(development.athleteGradings({ athleteId: ghost }, { authData: who }))).toBe(
        "not_found",
      );
      expect(await code(development.awards({ athleteId: ghost as never }, { authData: who }))).toBe(
        "not_found",
      );
    }
  });
});
