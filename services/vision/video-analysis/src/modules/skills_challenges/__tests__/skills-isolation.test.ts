import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { SkillChallengeRow } from "../functions/skills-entities";
import { setTenantFlag, skillsWorld, type SkillsWorld } from "../../../__tests__/test-world";

/*
 * Tenant isolation for skills challenges (security-tenancy-isolation-test): academy B can't list,
 * read, change or delete academy A's challenges or attempts; ids from another academy answer
 * not_found; both tables are RLS fail-closed and refuse a cross-tenant write.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: SkillsWorld;
let B: SkillsWorld;
let challengeA = "";
let attemptA = "";

beforeAll(async () => {
  A = await skillsWorld("ska");
  B = await skillsWorld("skb");
  for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.skillsChallenges", true);
  challengeA = (
    await video_analysis.createSkillChallenge(
      { idempotencyKey: idem(), teamId: A.u10.id, kind: "keepups" },
      { authData: A.coach },
    )
  ).id;
  attemptA = (
    await video_analysis.startSkillAttempt(
      { idempotencyKey: idem(), id: challengeA, athleteId: A.p[3]! },
      { authData: A.g3 },
    )
  ).id;
});
afterAll(async () => {
  for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.skillsChallenges", null);
});

describe("skills isolation", () => {
  it("B can't read, change or delete A's challenge or attempt", async () => {
    for (const who of [B.coach, B.owner, B.g3]) {
      const b = { authData: who };
      expect(await code(video_analysis.skillChallenge({ id: challengeA }, b))).toBe("not_found");
      expect(
        await code(
          video_analysis.closeSkillChallenge({ idempotencyKey: idem(), id: challengeA }, b),
        ),
      ).toBe("not_found");
      expect(
        await code(
          video_analysis.startSkillAttempt(
            { idempotencyKey: idem(), id: challengeA, athleteId: A.p[3]! },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          video_analysis.reviewSkillAttempt(
            { idempotencyKey: idem(), id: attemptA, decision: "reject" },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(video_analysis.deleteSkillAttempt({ idempotencyKey: idem(), id: attemptA }, b)),
      ).toBe("not_found");
      expect(await code(video_analysis.teamSkillChallenges({ teamId: A.u10.id }, b))).toBe(
        "not_found",
      );
    }
    // B's coach can't set a challenge on A's team id.
    expect(
      await code(
        video_analysis.createSkillChallenge(
          { idempotencyKey: idem(), teamId: A.u10.id, kind: "keepups" },
          { authData: B.coach },
        ),
      ),
    ).toBe("not_found");
    // A still has both.
    const d = await video_analysis.skillChallenge({ id: challengeA }, { authData: A.coach });
    expect(d.challenge.status).toBe("open");
    expect(d.attempts.map((x) => x.id)).toContain(attemptA);
  });

  it("withTenant sees only the caller's rows; RLS is fail-closed", async () => {
    const orm = await getOrm();
    expect(
      await withTenant(orm, { tenantID: B.tenantId }, (em) => em.count(SkillChallengeRow, {})),
    ).toBe(0);
    expect(
      await withTenant(orm, { tenantID: A.tenantId }, (em) => em.count(SkillChallengeRow, {})),
    ).toBeGreaterThan(0);
    for (const table of ["skill_challenges", "skill_attempts"]) {
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM ${table}`),
      );
      expect(Number(n[0]!.n)).toBe(0);
    }
    await expect(orm.em.fork().find(SkillChallengeRow, {})).rejects.toThrow(/tenant/);
  });

  it("B cannot write a row into A's academy (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute(
        `UPDATE skill_challenges SET status = 'closed' WHERE id = ?`,
        [fromPublicId("skillChallenge", challengeA)],
        "run",
      ),
    );
    expect(
      (await video_analysis.skillChallenge({ id: challengeA }, { authData: A.coach })).challenge
        .status,
    ).toBe("open");
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO skill_attempts (id, tenant_id, challenge_id, athlete_id, recorded_by, status, clip_state, created_at)
           VALUES (gen_random_uuid(), ?, ?, gen_random_uuid(), gen_random_uuid(), 'scored', 'none', now())`,
          [fromPublicId("tenant", A.tenantId), fromPublicId("skillChallenge", challengeA)],
        ),
      ),
    ).rejects.toThrow();
  });
});
