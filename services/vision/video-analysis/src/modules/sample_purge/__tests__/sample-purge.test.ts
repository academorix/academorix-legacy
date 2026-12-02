import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { development, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { auditMessage } from "#lib/audit";
import { idem } from "#lib/testing";
import {
  MetricReadingRow,
  SuggestionRow,
} from "../../../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../academorix/development/src/database/orm";
import { BoardRow } from "../../../../../../studio/studio/src/database/entities/entities";
import { getOrm as studioOrm } from "../../../../../../studio/studio/src/database/orm";
import { appendAuditEvent } from "../../../../../../platform/audit/src/modules/audit/services/chain.service";
import { coachedFixture } from "../../match_analysis/services/access.service";
import { VideoMatchRow, VideoTrackIdentityRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { startWorkflow } from "../../match_analysis/services/pipeline.service";
import { LocalFakeRunner } from "../../match_analysis/services/runner.service";
import {
  SkillAttemptRow,
  SkillChallengeRow,
} from "../../skills_challenges/functions/skills-entities.function";
import {
  asRealEngineResult,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../__tests__/test-world";

/*
 * The operator's sample-results purge (sample-purge.ts; CTO ruling 27 Nov 2026), Encore test.
 * The academy holds what an earlier demo-engine result left behind, seeded as the old code wrote
 * it, next to the same kinds of rows from a real engine's result:
 *   - an approved sample match (P3 linked): P3's video reading at its kick-off and two PlayerCard
 *     suggestions created then (one pending, one a coach already approved); a Coach Studio board
 *     whose open was audited on that match;
 *   - an approved real match (P4 linked): the same kinds of rows for P4, and its own board;
 *   - a sample skills attempt (P3) and a real one (P4), each with its progress reading.
 * Only operators may run it; report-only deletes nothing; a delete removes exactly the sample-linked
 * rows (the board archived, as Studio never deletes) and never a real one; a second run deletes 0.
 * Production's report-only default is the pure rule `purgeMode` (sample-purge-rules.test.ts): a
 * suite can't run as production.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

let w: VideoWorld;
const ids = { sampleMatch: "", realMatch: "", sampleBoard: "", realBoard: "" };
const kickOff = { sample: new Date(0), real: new Date(0) };
const skillAt = {
  sample: new Date("2026-11-20T16:00:00.000Z"),
  real: new Date("2026-11-20T17:00:00.000Z"),
};
const coach = (): AuthData & { tenantID: string } => ({ ...w.coach, tenantID: w.tenantId });
const reason = "Remove demo-engine results seeded before the sample label";

/** A match analysed by the demo engine, then linked (one athlete) and approved, as stored. */
async function analysedMatch(
  fixtureId: string,
  athleteId: string,
): Promise<{ id: string; at: Date }> {
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId },
    { authData: w.coach },
  );
  await startWorkflow(
    coach(),
    m.id,
    await coachedFixture(coach(), fixtureId),
    new LocalFakeRunner(),
  );
  return withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const row = await em.findOneOrFail(VideoMatchRow, { id: m.id });
    const track = await em.findOneOrFail(
      VideoTrackIdentityRow,
      { matchId: m.id, teamSide: row.teamSide, role: "player" },
      { orderBy: { trackId: "asc" } },
    );
    track.athleteId = athleteId;
    row.status = "approved";
    row.approvedBy = w.coach.userID;
    row.approvedAt = new Date();
    await em.flush();
    return { id: row.id, at: row.startsAt };
  });
}

/** What the old approval wrote to development for one athlete at a kick-off. */
async function seedDevelopment(matchId: string, athleteId: string, at: Date) {
  await development.recordVideoMeasurements(
    {
      matchId,
      sportKey: "football",
      teamId: w.u10.id,
      measuredAt: at.toISOString(),
      athletes: [
        { athleteId, metrics: [{ metric: "top_speed_mps", value: 7.1, confidence: 0.95 }] },
      ],
    },
    { authData: w.coach },
  );
  await withTenant(await devOrm(), { tenantID: w.tenantId }, async (em) => {
    for (const [attribute, status] of [
      ["pac", "pending"],
      ["acc", "approved"],
    ] as const)
      em.create(SuggestionRow, {
        id: newPublicId("suggestion"),
        tenantId: w.tenantId,
        athleteId,
        enrollmentId: newPublicId("enrollment"),
        teamId: w.u10.id,
        source: "video",
        testKey: null,
        value: 7.1,
        attribute,
        fromValue: 60,
        toValue: 62,
        basis: "Match video: top speed 7.1 m/s",
        evidence: null,
        status,
        createdAt: at,
        decidedBy: status === "pending" ? null : w.coach.userID,
        decidedByName: status === "pending" ? null : "Coach",
        decidedAt: status === "pending" ? null : new Date(),
        note: null,
        appliedAt: null,
      });
    await em.flush();
  });
}

/** A Coach Studio board and the audit entry its open wrote on the match. */
async function seedBoard(matchId: string): Promise<string> {
  const boardId = newPublicId("board");
  await withTenant(await studioOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(BoardRow, {
      id: boardId,
      tenantId: w.tenantId,
      teamId: w.u10.id,
      scopePath: null,
      title: "Match moment 02:05",
      sportKey: "football",
      ownerUserId: w.coach.userID,
      content: {},
      athleteIds: [],
      sharedWithAthletes: false,
      drillId: null,
      version: 1,
      updatedAt: new Date(),
      archivedAt: null,
    });
    await em.flush();
  });
  await appendAuditEvent(
    auditMessage(
      w.coach,
      w.tenantId,
      {
        action: "video_match.moment_opened",
        scopePath: "root",
        target: { type: "video_match", id: matchId, label: "match moment" },
        changes: [
          { field: "boardId", after: boardId, class: "internal" },
          { field: "tMs", after: 125_000, class: "internal" },
        ],
      },
      { name: "Member", operatorName: "Operator" },
    ),
  );
  return boardId;
}

/** A scored skills attempt (by `runner`) and the progress reading the old code counted for it. */
async function seedAttempt(athleteId: string, runner: string, at: Date) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const challengeId = newPublicId("skillChallenge");
    em.create(SkillChallengeRow, {
      id: challengeId,
      tenantId: w.tenantId,
      teamId: w.u10.id,
      sportKey: "football",
      kind: "keepups",
      note: null,
      status: "open",
      closesAt: null,
      createdBy: w.coach.userID,
      createdAt: at,
      closedAt: null,
    });
    // The challenge is stored first: the attempt names it by a plain column, and the database's
    // skill_attempts_challenge_id_fkey refuses an attempt whose challenge isn't there yet. Rule:
    // 98ccc61741 "feat(video): skills challenges in video-analysis — challenges, attempts,
    // scoring, leaderboard, retention".
    await em.flush();
    em.create(SkillAttemptRow, {
      id: newPublicId("skillAttempt"),
      tenantId: w.tenantId,
      challengeId,
      athleteId,
      recordedBy: w.coach.userID,
      status: "scored",
      clipState: "purged",
      fileId: null,
      objectKey: null,
      runner,
      value: 31,
      confidence: 0.95,
      flags: [],
      durationS: 30,
      errorCode: null,
      createdAt: at,
      uploadedAt: at,
      scoredAt: at,
      reviewedBy: null,
      reviewedAt: null,
      retentionUntil: null,
    });
    await em.flush();
  });
  await withTenant(await devOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(MetricReadingRow, {
      id: newPublicId("metricReading"),
      tenantId: w.tenantId,
      athleteId,
      metricKey: "skills.keepups",
      value: 31,
      source: "skills",
      measuredAt: at,
    });
    await em.flush();
  });
}

/** Every development row of one athlete the purge may touch, and the two boards. */
async function snapshot() {
  const dev = await withTenant(await devOrm(), { tenantID: w.tenantId }, async (em) => {
    const of = async (athleteId: string) => ({
      video: await em.count(MetricReadingRow, { athleteId, source: "video" }),
      suggestions: await em.count(SuggestionRow, { athleteId, source: "video" }),
      skills: await em.count(MetricReadingRow, { athleteId, source: "skills" }),
    });
    return { p3: await of(w.p[3] ?? ""), p4: await of(w.p[4] ?? "") };
  });
  const boards = await withTenant(await studioOrm(), { tenantID: w.tenantId }, async (em) => ({
    sampleArchived: !!(await em.findOneOrFail(BoardRow, { id: ids.sampleBoard })).archivedAt,
    realArchived: !!(await em.findOneOrFail(BoardRow, { id: ids.realBoard })).archivedAt,
  }));
  return { ...dev, ...boards };
}

const purge = (over: { reportOnly?: boolean } = {}, who: AuthData = w.operator) =>
  video_analysis.purgeSampleResults({ tenantId: w.tenantId, reason, ...over }, { authData: who });

beforeAll(async () => {
  w = await videoWorld("vsp");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  const p3 = w.p[3] ?? "";
  const p4 = w.p[4] ?? "";
  const sample = await analysedMatch(w.fixtureId, p3);
  const real = await analysedMatch(w.fixture2Id, p4);
  await asRealEngineResult(w.tenantId, real.id);
  ids.sampleMatch = sample.id;
  ids.realMatch = real.id;
  kickOff.sample = sample.at;
  kickOff.real = real.at;
  await seedDevelopment(sample.id, p3, sample.at);
  await seedDevelopment(real.id, p4, real.at);
  ids.sampleBoard = await seedBoard(sample.id);
  ids.realBoard = await seedBoard(real.id);
  await seedAttempt(p3, "fake", skillAt.sample);
  await seedAttempt(p4, "batch", skillAt.real);
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("sample results purge", () => {
  it("is for platform operators only: the academy's own coach is refused", async () => {
    expect(await code(purge({ reportOnly: true }, w.coach))).toBe("permission_denied");
  });

  it("the world: sample-derived and real rows side by side", async () => {
    expect(await snapshot()).toEqual({
      p3: { video: 1, suggestions: 2, skills: 1 },
      p4: { video: 1, suggestions: 2, skills: 1 },
      sampleArchived: false,
      realArchived: false,
    });
  });

  it("an attempt is never stored without its challenge (skill_attempts_challenge_id_fkey)", async () => {
    // Rule: 98ccc61741 "feat(video): skills challenges in video-analysis — challenges, attempts,
    // scoring, leaderboard, retention" (the foreign key seedAttempt flushes for).
    const err = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      em.create(SkillAttemptRow, {
        id: newPublicId("skillAttempt"),
        tenantId: w.tenantId,
        challengeId: newPublicId("skillChallenge"),
        athleteId: w.p[3] ?? "",
        recordedBy: w.coach.userID,
        status: "scored",
        clipState: "purged",
        fileId: null,
        objectKey: null,
        runner: "fake",
        value: 31,
        confidence: 0.95,
        flags: [],
        durationS: 30,
        errorCode: null,
        createdAt: skillAt.sample,
        uploadedAt: skillAt.sample,
        scoredAt: skillAt.sample,
        reviewedBy: null,
        reviewedAt: null,
        retentionUntil: null,
      });
      await em.flush();
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(String((err as Error | null)?.message ?? err)).toContain(
      "skill_attempts_challenge_id_fkey",
    );
  });

  it("report only: the counts of what a delete would remove, and nothing is deleted", async () => {
    const before = await snapshot();
    const r = await purge({ reportOnly: true });
    expect(r.mode).toBe("report");
    expect(r.production).toBe(false);
    expect(r.academies).toEqual([
      {
        tenantId: w.tenantId,
        sampleMatches: 1,
        sampleAttempts: 1,
        videoReadings: 1,
        suggestions: 2,
        suggestionsDecided: 1,
        skillReadings: 1,
        boards: 1,
        ambiguous: 0,
      },
    ]);
    expect(await snapshot()).toEqual(before);
  });

  it("delete: exactly the sample-linked rows go; the real result's rows are never touched", async () => {
    const r = await purge();
    expect(r.mode).toBe("delete");
    expect(r.totals).toMatchObject({
      videoReadings: 1,
      suggestions: 2,
      suggestionsDecided: 1,
      skillReadings: 1,
      boards: 1,
    });
    expect(await snapshot()).toEqual({
      p3: { video: 0, suggestions: 0, skills: 0 },
      p4: { video: 1, suggestions: 2, skills: 1 },
      sampleArchived: true,
      realArchived: false,
    });
    // The real rows are still exactly the ones written at the real match's kick-off.
    const real = await withTenant(await devOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(MetricReadingRow, { athleteId: w.p[4] ?? "", source: "video" }),
    );
    expect(real.map((x) => x.measuredAt.toISOString())).toEqual([kickOff.real.toISOString()]);
  });

  it("a second run deletes 0 (idempotent); the sample result itself stays, labelled", async () => {
    const r = await purge();
    expect(r.mode).toBe("delete");
    expect(r.totals).toMatchObject({
      sampleMatches: 1,
      sampleAttempts: 1,
      videoReadings: 0,
      suggestions: 0,
      suggestionsDecided: 0,
      skillReadings: 0,
      boards: 0,
    });
    const m = await video_analysis.videoMatch({ id: ids.sampleMatch }, { authData: w.coach });
    expect(m.sample).toBe(true);
  });
});
