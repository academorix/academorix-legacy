import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { coachedFixture } from "./access";
import { VideoMatchRow, VideoTrackIdentityRow } from "./entities";
import { getOrm } from "./orm";
import { startWorkflow } from "./pipeline";
import { LocalFakeRunner } from "./runner";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * Tenant isolation for video-analysis (security-tenancy-isolation-test): academy B can't list,
 * read, update or delete academy A's matches, identities or summaries; client-supplied ids from
 * another academy answer not_found; every tenant-owned table is RLS fail-closed.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: VideoWorld;
let B: VideoWorld;
let matchA = "";

beforeAll(async () => {
  A = await videoWorld("via");
  B = await videoWorld("vib");
  for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.analysis", true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: A.fixtureId },
    { authData: A.coach },
  );
  matchA = m.id;
  // The job straight through the runner seam (this file never reads the runner flag).
  const coach = A.coach as AuthData & { tenantID: string };
  await startWorkflow(
    coach,
    matchA,
    await coachedFixture(coach, A.fixtureId),
    new LocalFakeRunner(),
  );
});
afterAll(async () => {
  for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("video-analysis isolation", () => {
  it("B can't read, list, change or delete A's match", async () => {
    const b = { authData: B.coach };
    const bo = { authData: B.owner };
    expect(await code(video_analysis.videoMatch({ id: matchA }, b))).toBe("not_found");
    expect(await code(video_analysis.videoMatch({ id: matchA }, bo))).toBe("not_found");
    expect(await code(video_analysis.matchIdentities({ id: matchA }, bo))).toBe("not_found");
    expect(await code(video_analysis.videoMatches({ fixtureId: A.fixtureId }, bo))).toBe(
      "not_found",
    );
    expect(
      await code(
        video_analysis.setTrackIdentity(
          { idempotencyKey: idem(), id: matchA, trackId: "t2", athleteId: A.p[3]! },
          bo,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(video_analysis.approveMatch({ idempotencyKey: idem(), id: matchA }, bo)),
    ).toBe("not_found");
    expect(
      await code(video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchA }, bo)),
    ).toBe("not_found");
    expect((await video_analysis.videoSummary({ fixtureId: A.fixtureId }, bo)).matches).toEqual([]);
    // A still has it, untouched.
    expect((await video_analysis.videoMatch({ id: matchA }, { authData: A.coach })).status).toBe(
      "review",
    );
  });

  it("B's own coach can't use A's fixture id to create a match", async () => {
    expect(
      await code(
        video_analysis.createVideoMatch(
          { idempotencyKey: idem(), fixtureId: A.fixtureId },
          { authData: B.coach },
        ),
      ),
    ).toBe("not_found");
  });

  it("withTenant sees only the caller's rows", async () => {
    const orm = await getOrm();
    expect(
      await withTenant(orm, { tenantID: B.tenantId }, (em) => em.count(VideoMatchRow, {})),
    ).toBe(0);
    expect(
      await withTenant(orm, { tenantID: B.tenantId }, (em) => em.count(VideoTrackIdentityRow, {})),
    ).toBe(0);
    expect(
      await withTenant(orm, { tenantID: A.tenantId }, (em) => em.count(VideoTrackIdentityRow, {})),
    ).toBeGreaterThan(0);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    for (const table of [
      "video_matches",
      "video_jobs",
      "video_track_identities",
      "video_events",
      "video_player_metrics",
    ]) {
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM ${table}`),
      );
      expect(Number(n[0]!.n)).toBe(0);
    }
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(VideoMatchRow, {})).rejects.toThrow(/tenant/);
  });

  it("B cannot write a row into A's academy (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `UPDATE video_matches SET status = 'approved' WHERE id = ?`,
          [fromPublicId("videoMatch", matchA)],
          "run",
        ),
      ),
    ).resolves.toBeDefined();
    expect((await video_analysis.videoMatch({ id: matchA }, { authData: A.coach })).status).toBe(
      "review",
    );
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO video_events (id, tenant_id, match_id, job_id, kind, t_ms, track_id, x_m, y_m, confidence)
           VALUES (gen_random_uuid(), ?, ?, gen_random_uuid(), 'pass', 0, NULL, 0, 0, 1)`,
          [fromPublicId("tenant", A.tenantId), fromPublicId("videoMatch", matchA)],
        ),
      ),
    ).rejects.toThrow();
  });
});
