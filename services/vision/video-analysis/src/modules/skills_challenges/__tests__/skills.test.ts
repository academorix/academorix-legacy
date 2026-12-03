import {
  fakeSkillResult,
  SKILL_CHALLENGES,
  SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, files, safety, settings, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { MetricReadingRow } from "../../../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../academorix/development/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import { FileRow } from "../../../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../../platform/files/src/database/orm";
import { ConsentRow } from "../../../../../../care/safety/src/database/entities/entities";
import { getOrm as safetyOrm } from "../../../../../../care/safety/src/database/orm";
import { getOrm } from "../../../database/orm";
import { countShortVideo } from "../functions/skills-allowance.function";
import { SkillAttemptRow, SkillChallengeRow } from "../functions/skills-entities.function";
import { onSkillsConsentChanged, runSkillsRetention } from "../actions/skills-internal.action";
import { MAX_ATTEMPTS_PER_DAY } from "../actions/skills-api.action";
import { ingestSkillResult } from "../services/skills-pipeline.service";
import {
  BatchSkillRunner,
  LocalFakeSkillRunner,
  skillRunnerFor,
} from "../services/skills-runner.service";
import { forgetSkillsSettings } from "../listeners/skills-settings.listener";
import { setAi, setTenantFlag, skillsWorld, type SkillsWorld } from "../../../__tests__/test-world";

/*
 * Skills challenges (AI scope wave 2), Encore test: flag off does nothing; only the team's coach
 * sets and closes challenges, and only from the sport's catalogue; a guardian records for their
 * own child with a skills challenges consent (an adult athlete for themself); the clip is private and signed; the local
 * fake scores it and meters it, and its sample score stays off progress (a real engine's counted
 * score goes on it, "coach review"); families see their own child and anonymous
 * ranks, a first name only when the academy shows names AND that child has consent; coaches see
 * the whole team; uncertain attempts wait for the coach; raw clips are purged after the
 * academy's retention while the result stays; a consent withdrawal removes the attempts; only
 * the fake runner runs.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: SkillsWorld;
let challengeId = "";
const as = (who: AuthData) => ({ authData: who });

const rows = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    challenges: await em.count(SkillChallengeRow, {}),
    attempts: await em.find(SkillAttemptRow, {}, { orderBy: { createdAt: "asc" } }),
  }));
const readings = async (athleteId: string) =>
  withTenant(await devOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(MetricReadingRow, { athleteId: athleteId as never, source: "skills" }),
  );

/** Start an attempt, upload a small fake clip through the signed part URLs, then score it. */
async function record(who: AuthData, athleteId: string, sizeBytes = 4096) {
  const a = await video_analysis.startSkillAttempt(
    { idempotencyKey: idem(), id: challengeId, athleteId },
    as(who),
  );
  const up = await video_analysis.requestSkillUpload(
    {
      idempotencyKey: idem(),
      id: a.id,
      name: "keepups.mp4",
      mime: "video/mp4",
      sizeBytes,
      durationS: 42,
    },
    as(who),
  );
  for (const p of up.parts) {
    const token = tokenOf(p.url);
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(200);
  }
  return { attempt: a, upload: up };
}

beforeAll(async () => {
  w = await skillsWorld("skl");
});
afterAll(async () => {
  await setTenantFlag(w.tenantId, "video.skillsChallenges", null);
});

describe("video.skillsChallenges off (the default)", () => {
  it("every skills endpoint is not_found and nothing is stored or scored", async () => {
    const fakeC = newPublicId("skillChallenge");
    const fakeA = newPublicId("skillAttempt");
    const calls: (() => Promise<unknown>)[] = [
      () => video_analysis.skillTeams(as(w.coach)),
      () => video_analysis.teamSkillChallenges({ teamId: w.u10.id }, as(w.coach)),
      () =>
        video_analysis.createSkillChallenge(
          { idempotencyKey: idem(), teamId: w.u10.id, kind: "keepups" },
          as(w.coach),
        ),
      () => video_analysis.closeSkillChallenge({ idempotencyKey: idem(), id: fakeC }, as(w.coach)),
      () => video_analysis.skillChallenge({ id: fakeC }, as(w.g3)),
      () =>
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: fakeC, athleteId: w.p[3]! },
          as(w.g3),
        ),
      () =>
        video_analysis.requestSkillUpload(
          {
            idempotencyKey: idem(),
            id: fakeA,
            name: "x.mp4",
            mime: "video/mp4",
            sizeBytes: 10,
            durationS: 5,
          },
          as(w.g3),
        ),
      () => video_analysis.skillUploaded({ idempotencyKey: idem(), id: fakeA }, as(w.g3)),
      () =>
        video_analysis.reviewSkillAttempt(
          { idempotencyKey: idem(), id: fakeA, decision: "accept" },
          as(w.coach),
        ),
      () => video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: fakeA }, as(w.g3)),
      () => video_analysis.submitSkillResult({ id: fakeA, result: {} }, as(w.g3)),
    ];
    for (const c of calls) expect(await code(c())).toBe("not_found");
    const r = await rows();
    expect(r.challenges).toBe(0);
    expect(r.attempts).toHaveLength(0);
  });

  it("turned off after the upload, the clip is never scored", async () => {
    await setTenantFlag(w.tenantId, "video.skillsChallenges", true);
    const c = await video_analysis.createSkillChallenge(
      { idempotencyKey: idem(), teamId: w.u10.id, kind: "keepups", note: "Both feet" },
      as(w.coach),
    );
    challengeId = c.id;
    const { attempt } = await record(w.g3, w.p[3]!);
    await setTenantFlag(w.tenantId, "video.skillsChallenges", false);
    expect(
      await code(
        video_analysis.skillUploaded({ idempotencyKey: idem(), id: attempt.id }, as(w.g3)),
      ),
    ).toBe("not_found");
    const x = (await rows()).attempts.find((y) => y.id === attempt.id)!;
    expect(x.status).toBe("awaiting_upload");
    expect(x.value).toBeNull();
    await setTenantFlag(w.tenantId, "video.skillsChallenges", true);
    // The abandoned attempt goes (and its clip with it).
    await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: attempt.id }, as(w.g3));
  });
});

describe("challenges", () => {
  it("only the team's coach sets one, and only from the sport's catalogue", async () => {
    for (const who of [w.guardian, w.otherCoach, w.g3, w.adult])
      expect(
        await code(
          video_analysis.createSkillChallenge(
            { idempotencyKey: idem(), teamId: w.u10.id, kind: "keepups" },
            as(who),
          ),
        ),
      ).toBe("not_found");
    // Bounces are a basketball / handball challenge, not football's.
    expect(
      await code(
        video_analysis.createSkillChallenge(
          { idempotencyKey: idem(), teamId: w.u10.id, kind: "bounces_30s" },
          as(w.coach),
        ),
      ),
    ).toBe("invalid_argument");
    const list = await video_analysis.teamSkillChallenges({ teamId: w.u10.id }, as(w.coach));
    expect(list.coach).toBe(true);
    expect(list.catalogue).toEqual(["keepups", "wall_passes_30s", "cone_dribble"]);
    expect(list.challenges.map((c) => c.id)).toContain(challengeId);
    // A family sees the team's challenges but no catalogue.
    const fam = await video_analysis.teamSkillChallenges({ teamId: w.u10.id }, as(w.g3));
    expect(fam.coach).toBe(false);
    expect(fam.catalogue).toEqual([]);
    // Another team's coach sees nothing of this team.
    expect(
      await code(video_analysis.teamSkillChallenges({ teamId: w.u10.id }, as(w.otherCoach))),
    ).toBe("not_found");
  });

  it("the teams list answers the coach's teams and a family's child's team", async () => {
    const coach = await video_analysis.skillTeams(as(w.coach));
    expect(coach.teams.find((t) => t.id === w.u10.id)).toMatchObject({
      coach: true,
      openChallenges: 1,
    });
    const g3 = await video_analysis.skillTeams(as(w.g3));
    expect(g3.teams).toHaveLength(1);
    expect(g3.teams[0]).toMatchObject({ id: w.u10.id, coach: false });
    expect(g3.teams[0]!.own.map((o) => o.athleteId)).toEqual([w.p[3]]);
  });
});

describe("attempts", () => {
  it("a guardian records for their consented child: private clip, fake scoring, never progress", async () => {
    const { attempt } = await record(w.g3, w.p[3]!);
    const x0 = (await rows()).attempts.find((y) => y.id === attempt.id)!;
    expect(x0.fileId).not.toBeNull();
    // The raw clip answers nobody, its recorder included.
    expect(await code(files.downloadUrl({ fileId: x0.fileId! }, as(w.g3)))).toBe("not_found");
    const done = await video_analysis.skillUploaded(
      { idempotencyKey: idem(), id: attempt.id },
      as(w.g3),
    );
    const fake = fakeSkillResult(SKILL_CHALLENGES.keepups);
    expect(done).toMatchObject({ status: "scored", clipState: "stored", value: fake.value });
    // Scored by the demo engine: the server marks it so the apps label it "Sample result" (G-15).
    expect(done.sample).toBe(true);
    // ... and it was processed nowhere real, so no place is disclosed.
    expect(done.processedIn).toBeNull();
    expect(Date.parse(done.retentionUntil!) - Date.parse(done.scoredAt!)).toBe(30 * 86_400_000);
    const x = (await rows()).attempts.find((y) => y.id === attempt.id)!;
    expect(x.runner).toBe("fake");
    expect(x.gpuSeconds).toBe(fake.gpuSeconds);
    expect(x.credits).toBeGreaterThan(0);
    // A sample score counts on its labelled board only: it never goes on the child's progress.
    expect(await readings(w.p[3]!)).toEqual([]);
    // A retry with a new key changes nothing: the attempt is already scored.
    await video_analysis.skillUploaded({ idempotencyKey: idem(), id: attempt.id }, as(w.g3));
    expect(await readings(w.p[3]!)).toEqual([]);
  });

  it("no consent, someone else's child or a long clip is refused", async () => {
    // P0's guardian never agreed to skills challenges.
    expect(
      await code(
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: challengeId, athleteId: w.p[0]! },
          as(w.guardian),
        ),
      ),
    ).toBe("failed_precondition");
    // G3 is not P4's guardian; the coach doesn't record for families.
    for (const who of [w.g3, w.coach])
      expect(
        await code(
          video_analysis.startSkillAttempt(
            { idempotencyKey: idem(), id: challengeId, athleteId: w.p[4]! },
            as(who),
          ),
        ),
      ).toBe("not_found");
    const a = await video_analysis.startSkillAttempt(
      { idempotencyKey: idem(), id: challengeId, athleteId: w.p[4]! },
      as(w.g4),
    );
    expect(
      await code(
        video_analysis.requestSkillUpload(
          {
            idempotencyKey: idem(),
            id: a.id,
            name: "x.mp4",
            mime: "video/mp4",
            sizeBytes: 100,
            durationS: 75,
          },
          as(w.g4),
        ),
      ),
    ).toBe("invalid_argument");
    await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: a.id }, as(w.g4));
  });

  it("the field-camera video analysis consent alone does not cover filming at home", async () => {
    // P2 (an adult) agreed to video analysis for themself, not to skills challenges.
    expect(
      await code(
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: challengeId, athleteId: w.p[2]! },
          as(w.adult),
        ),
      ),
    ).toBe("failed_precondition");
    const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.adult));
    expect(d.recorders).toEqual([{ athleteId: w.p[2], firstName: "P2", consented: false }]);
  });

  it("the refusal names what is missing: the family consent first, then the toggle", async () => {
    const message = (p: Promise<unknown>) =>
      p.then(
        () => "ok",
        (e: unknown) => (e instanceof Error ? e.message : String(e)),
      );
    const p0 = w.p.at(0);
    const p2 = w.p.at(2);
    if (!p0 || !p2) throw new Error("setup: the world has P0 and P2");
    // P0's family never gave the first-use family consent (27 Nov 2026): the toggle can't help.
    expect(
      await message(
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: challengeId, athleteId: p0 },
          as(w.guardian),
        ),
      ),
    ).toMatch(/family's data consent/);
    // P2 decides for themself (18+): no family consent to give, the toggle is what is missing.
    expect(
      await message(
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: challengeId, athleteId: p2 },
          as(w.adult),
        ),
      ),
    ).toMatch(/Consent Centre/);
  });

  it("an adult athlete records for themself once they agree to skills challenges", async () => {
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[2]!, kind: "skills_challenges", granted: true },
      as(w.adult),
    );
    const { attempt } = await record(w.adult, w.p[2]!);
    const done = await video_analysis.skillUploaded(
      { idempotencyKey: idem(), id: attempt.id },
      as(w.adult),
    );
    expect(done.status).toBe("scored");
  });

  it("a player starts at most ten attempts a day", async () => {
    const started: string[] = [];
    try {
      const start = () =>
        code(
          video_analysis
            .startSkillAttempt(
              { idempotencyKey: idem(), id: challengeId, athleteId: w.p[2]! },
              as(w.adult),
            )
            .then((x) => started.push(x.id)),
        );
      // P2 already recorded one attempt today: nine more start, the eleventh is refused.
      const outcomes: string[] = [];
      for (let i = 0; i < MAX_ATTEMPTS_PER_DAY; i++) outcomes.push(await start());
      expect(outcomes).toEqual([
        ...Array(MAX_ATTEMPTS_PER_DAY - 1).fill("ok"),
        "resource_exhausted",
      ]);
      const today = (await rows()).attempts.filter((y) => y.athleteId === w.p[2]);
      expect(today).toHaveLength(MAX_ATTEMPTS_PER_DAY);
    } finally {
      for (const id of started)
        await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id }, as(w.adult));
    }
  });

  it("with the academy's AI off or its credits used, a clip waits and is not scored", async () => {
    const { attempt } = await record(w.g3, w.p[3]!);
    try {
      await setAi(w, true, 0);
      expect(
        await code(
          video_analysis.skillUploaded({ idempotencyKey: idem(), id: attempt.id }, as(w.g3)),
        ),
      ).toBe("resource_exhausted");
      await setAi(w, false, null);
      expect(
        await code(
          video_analysis.skillUploaded({ idempotencyKey: idem(), id: attempt.id }, as(w.g3)),
        ),
      ).toBe("failed_precondition");
      const x = (await rows()).attempts.find((y) => y.id === attempt.id)!;
      expect([x.status, x.value, x.runner]).toEqual(["awaiting_upload", null, null]);
    } finally {
      await setAi(w, true, null);
      await video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: attempt.id }, as(w.g3));
    }
  });

  it("the allowance hook counts nothing until the Video Analytics pool exists", async () => {
    expect(await countShortVideo(w.g4 as AuthData & { tenantID: string }, "ska_x")).toEqual({
      counted: false,
      reason: "pool_missing",
    });
  });
});

describe("the leaderboard privacy rule", () => {
  beforeAll(async () => {
    // P4 scores too: three athletes on the board (P2, P3, P4).
    const { attempt } = await record(w.g4, w.p[4]!);
    await video_analysis.skillUploaded({ idempotencyKey: idem(), id: attempt.id }, as(w.g4));
  });

  it("families see their own child and anonymous ranks by default", async () => {
    const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.g4));
    expect(d.showNames).toBe(false);
    expect(d.leaderboard).toHaveLength(3);
    // Every ranked score came from the fake scorer: the board is marked a sample (G-15).
    expect(d.sample).toBe(true);
    expect(d.processedIn).toBeNull();
    expect(d.attempts.every((x) => x.processedIn === null)).toBe(true);
    const own = d.leaderboard.filter((r) => r.own);
    expect(own.map((r) => [r.athleteId, r.name])).toEqual([[w.p[4], "P4"]]);
    for (const r of d.leaderboard.filter((x) => !x.own)) {
      expect(r.athleteId).toBeNull();
      expect(r.name).toBeNull();
    }
    // Their own attempts only, never another family's.
    expect(d.attempts.every((x) => x.athleteId === w.p[4])).toBe(true);
    expect(JSON.stringify(d)).not.toContain(w.p[3]!);
  });

  it("coaches see the whole team with full names", async () => {
    const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.coach));
    expect(d.leaderboard.map((r) => r.name).sort()).toEqual([
      "P2 U10Boys",
      "P3 U10Boys",
      "P4 U10Boys",
    ]);
    expect(d.attempts.length).toBeGreaterThanOrEqual(3);
  });

  it("with names shown, only children whose family agreed are named", async () => {
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "skills.leaderboard.showNames", value: true },
      as(w.owner),
    );
    await forgetSkillsSettings(w.tenantId);
    try {
      const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.g4));
      expect(d.showNames).toBe(true);
      const names = d.leaderboard.map((r) => r.name);
      // P3 agreed (leaderboard_name); P2 didn't: still anonymous. Never a last name or an id.
      expect(names).toContain("P3");
      expect(names).toContain("P4");
      expect(names.filter((n) => n === null)).toHaveLength(1);
      expect(d.leaderboard.filter((r) => !r.own).every((r) => r.athleteId === null)).toBe(true);
      expect(JSON.stringify(d.leaderboard)).not.toContain("U10Boys");
    } finally {
      await settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "tenant",
          key: "skills.leaderboard.showNames",
          value: false,
        },
        as(w.owner),
      );
      await forgetSkillsSettings(w.tenantId);
    }
  });
});

describe("consent is re-checked on every read", () => {
  it("a withdrawal takes the athlete off every board at once, before the subscriber runs", async () => {
    // P2's withdrawal is written straight into safety's ledger, so no `consent-changed` message is
    // published: encore test delivers Pub/Sub asynchronously, and the subscriber would otherwise
    // delete the attempts while this test reads them. What is tested is the read-time re-check.
    const decide = async (granted: boolean) =>
      withTenant(await safetyOrm(), { tenantID: w.tenantId }, async (em) => {
        em.create(ConsentRow, {
          id: newPublicId("consentEntry") as never,
          tenantId: w.tenantId as never,
          athleteId: w.p[2]! as never,
          kind: "skills_challenges",
          granted,
          byUser: w.adult.userID as never,
          byName: "P2",
          at: new Date(),
          note: null,
          // The current wording: a yes to an older one would only ask again (ACA-2125).
          textVersion: SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
        });
        await em.flush();
      });
    await decide(false);
    try {
      expect((await rows()).attempts.some((y) => y.athleteId === w.p[2])).toBe(true);
      const coach = await video_analysis.skillChallenge({ id: challengeId }, as(w.coach));
      expect(coach.leaderboard.map((r) => r.name).sort()).toEqual(["P3 U10Boys", "P4 U10Boys"]);
      expect(coach.attempts.some((x) => x.athleteId === w.p[2])).toBe(false);
      expect(coach.challenge.ranked).toBe(2);
      const g4 = await video_analysis.skillChallenge({ id: challengeId }, as(w.g4));
      expect(g4.leaderboard).toHaveLength(2);
      expect(g4.challenge.ranked).toBe(2);
      const list = await video_analysis.teamSkillChallenges({ teamId: w.u10.id }, as(w.coach));
      expect(list.challenges.find((c) => c.id === challengeId)!.ranked).toBe(2);
      const self = await video_analysis.skillChallenge({ id: challengeId }, as(w.adult));
      expect(self.leaderboard.some((r) => r.own)).toBe(false);
      expect(self.attempts).toEqual([]);
    } finally {
      // A later decision, so it is the one that stands.
      await new Promise((r) => setTimeout(r, 5));
      await decide(true);
    }
    expect(
      (await video_analysis.skillChallenge({ id: challengeId }, as(w.coach))).leaderboard,
    ).toHaveLength(3);
  });
});

describe("coach review", () => {
  it("an uncertain result waits for the coach; accepting counts it, rejecting removes it", async () => {
    const { attempt } = await record(w.g4, w.p[4]!);
    // Put the attempt in front of a real engine by hand (the suite can only run the demo one,
    // whose sample score never goes on progress), then load a low-confidence result.
    const c = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const x = await em.findOneOrFail(SkillAttemptRow, { id: attempt.id as never });
      x.status = "processing";
      x.runner = "batch";
      await em.flush();
      return em.findOneOrFail(SkillChallengeRow, { id: challengeId as never });
    });
    const unsure = {
      ...fakeSkillResult(SKILL_CHALLENGES.keepups),
      value: 31,
      confidence: 0.52,
      flags: ["ball_lost"],
    };
    await ingestSkillResult(w.g4 as AuthData & { tenantID: string }, attempt.id, unsure, c);
    const before = (await readings(w.p[4]!)).length;
    const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.coach));
    const x = d.attempts.find((y) => y.id === attempt.id)!;
    expect(x).toMatchObject({ status: "needs_review", flags: ["ball_lost"] });
    expect(d.challenge.toReview).toBe(1);
    // Not on the leaderboard yet.
    expect(d.leaderboard.some((r) => r.value === 31)).toBe(false);
    // Families can't review.
    expect(
      await code(
        video_analysis.reviewSkillAttempt(
          { idempotencyKey: idem(), id: attempt.id, decision: "accept" },
          as(w.g4),
        ),
      ),
    ).toBe("not_found");
    const ok = await video_analysis.reviewSkillAttempt(
      { idempotencyKey: idem(), id: attempt.id, decision: "accept" },
      as(w.coach),
    );
    expect(ok.status).toBe("scored");
    expect((await readings(w.p[4]!)).length).toBe(before + 1);
    const no = await video_analysis.reviewSkillAttempt(
      { idempotencyKey: idem(), id: attempt.id, decision: "reject" },
      as(w.coach),
    );
    expect(no.status).toBe("rejected");
    expect((await readings(w.p[4]!)).length).toBe(before);
  });

  it("a result for another challenge or with an extra field is refused and the attempt fails", async () => {
    const { attempt } = await record(w.g4, w.p[4]!);
    const c = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const x = await em.findOneOrFail(SkillAttemptRow, { id: attempt.id as never });
      x.status = "processing";
      await em.flush();
      return em.findOneOrFail(SkillChallengeRow, { id: challengeId as never });
    });
    const wrong = fakeSkillResult(SKILL_CHALLENGES.cone_dribble);
    await expect(
      ingestSkillResult(
        w.g4 as AuthData & { tenantID: string },
        attempt.id,
        { ...wrong, face: [1] },
        c,
      ),
    ).rejects.toThrow(/invalid result/);
    const x = (await rows()).attempts.find((y) => y.id === attempt.id)!;
    expect([x.status, x.errorCode]).toEqual(["failed", "invalid_result"]);
  });
});

describe("retention and consent", () => {
  it("raw clips go after the academy's retention; the result stays", async () => {
    const scored = (await rows()).attempts.find(
      (y) => y.athleteId === w.p[3] && y.status === "scored",
    )!;
    expect(scored.clipState).toBe("stored");
    const fileId = scored.fileId!;
    // Nothing is due yet.
    await runSkillsRetention(new Date());
    expect((await rows()).attempts.find((y) => y.id === scored.id)!.clipState).toBe("stored");
    const purged = await runSkillsRetention(new Date(Date.now() + 31 * 86_400_000));
    expect(purged.purged).toBeGreaterThanOrEqual(1);
    const after = (await rows()).attempts.find((y) => y.id === scored.id)!;
    expect([after.clipState, after.objectKey, after.fileId]).toEqual(["purged", null, null]);
    expect(after.value).toBe(scored.value);
    expect(after.status).toBe("scored");
    const file = await withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOne(FileRow, { id: fileId as never }),
    );
    expect(file).toBeNull();
    // The leaderboard still has the result.
    const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.coach));
    expect(d.leaderboard.some((r) => r.athleteId === w.p[3])).toBe(true);
  });

  it("a skills challenges withdrawal removes the athlete's attempts and progress readings", async () => {
    expect((await rows()).attempts.some((y) => y.athleteId === w.p[4])).toBe(true);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[4]!, kind: "skills_challenges", granted: false },
      as(w.g4),
    );
    const msg = {
      version: 1 as const,
      dedupeKey: "test-consent",
      tenantId: w.tenantId,
      athleteId: w.p[4]!,
      kind: "skills_challenges",
      granted: false,
      occurredAt: new Date().toISOString(),
    };
    // The field-camera consent is not what skills rely on: its withdrawal removes nothing here.
    expect((await onSkillsConsentChanged({ ...msg, kind: "video_analysis" })).removed).toBe(0);
    const r = await onSkillsConsentChanged(msg);
    expect(r.removed).toBeGreaterThan(0);
    expect((await rows()).attempts.some((y) => y.athleteId === w.p[4])).toBe(false);
    expect(await readings(w.p[4]!)).toHaveLength(0);
    // A redelivery removes nothing more; a grant or another kind is ignored.
    expect((await onSkillsConsentChanged(msg)).removed).toBe(0);
    expect((await onSkillsConsentChanged({ ...msg, kind: "photo" })).removed).toBe(0);
    // And P4 can't record any more.
    expect(
      await code(
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: challengeId, athleteId: w.p[4]! },
          as(w.g4),
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("the runner seam and closing", () => {
  it("only the fake runs; anything else is refused before the clip is scored", async () => {
    expect(skillRunnerFor("fake")).toBeInstanceOf(LocalFakeSkillRunner);
    expect(() => skillRunnerFor("batch")).toThrow(/not configured until the video DPIA is signed/);
    expect(() => skillRunnerFor("gpu-cloud")).toThrow(/only "fake"/);
    await expect(new BatchSkillRunner().run()).rejects.toThrow(/video DPIA/);
    const { attempt } = await record(w.g3, w.p[3]!);
    const setRunner = (value: string | null) =>
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "global",
          key: "video.skills.runner",
          value,
          reason: "test",
        },
        as(w.operator),
      );
    // The skills kind has its own flag (runner-choice.ts RUNNER_FLAGS); "cloudrun" is a value it
    // accepts, and the server refuses it before the clip is scored while the video privacy
    // assessment is unsigned (the global match flag no longer drives skills).
    await setRunner("cloudrun");
    try {
      expect(
        await code(
          video_analysis.skillUploaded({ idempotencyKey: idem(), id: attempt.id }, as(w.g3)),
        ),
      ).toBe("failed_precondition");
    } finally {
      await setRunner(null);
    }
    const x = (await rows()).attempts.find((y) => y.id === attempt.id)!;
    expect([x.status, x.runner, x.value]).toEqual(["awaiting_upload", null, null]);
  });

  it("a closed challenge takes no attempts; the leaderboard stays", async () => {
    expect(
      await code(
        video_analysis.closeSkillChallenge({ idempotencyKey: idem(), id: challengeId }, as(w.g3)),
      ),
    ).toBe("not_found");
    const c = await video_analysis.closeSkillChallenge(
      { idempotencyKey: idem(), id: challengeId },
      as(w.coach),
    );
    expect(c.status).toBe("closed");
    expect(
      await code(
        video_analysis.startSkillAttempt(
          { idempotencyKey: idem(), id: challengeId, athleteId: w.p[3]! },
          as(w.g3),
        ),
      ),
    ).toBe("failed_precondition");
    const d = await video_analysis.skillChallenge({ id: challengeId }, as(w.g3));
    expect(d.leaderboard.length).toBeGreaterThan(0);
  });
});
