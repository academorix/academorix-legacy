import { beforeAll, describe, expect, it } from "vitest";
import { development } from "~encore/clients";

import { idem } from "../lib/testing";
import { AwardRow, CardRow, ScoutingNoteRow, TestResultRow } from "./entities";
import { getOrm } from "./orm";
import { code, daysAgo, devWorld, type DevWorld } from "./test-world";

let A: DevWorld;
let B: DevWorld;
let sessionA: string;
let noteSubject: { kind: string; id: string };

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
  });
});
