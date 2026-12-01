// Academorix file contract:
// Purpose: tenant isolation for the pass map and the spoken note (ACA-1430): academy B can't read, list, change, play or delete academy A's, a query outside a tenant sees nothing, and the new table refuses a foreign row.
// Boundary: encore test world of video-analysis with the local fake runner and file scan; two synthetic academies with both flags on, so a not_found is the tenant rule and not a flag.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { MATCH_NOTE_PURPOSE } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { files, video_analysis } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import { idem } from "../../../../platform/service-kit/testing";
import { coachedFixture } from "../modules/match_analysis/services/access.service";
import { VideoMatchNoteRow } from "../database/entities/entities";
import { recording } from "../modules/video_analysis/functions/test-fixtures";
import { getOrm } from "../database/orm";
import { startWorkflow } from "../modules/match_analysis/services/pipeline.service";
import { LocalFakeRunner } from "../modules/match_analysis/services/runner.service";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * Tenant isolation for the pass map and the spoken note (security-tenancy-isolation-test). Both
 * academies have `video.analysis`, `video.passMap` and `video.matchNote` on. A has an analysed
 * match with a spoken note; B cannot list, read, play, replace, remove or map it, nor keep B's own
 * recording against A's match id; a client-supplied id from another academy answers not_found; the
 * table is RLS fail-closed and refuses a row written for A from B's session.
 */

const FLAGS = ["video.analysis", "video.passMap", "video.matchNote"];

let A: VideoWorld;
let B: VideoWorld;
let matchA = "";
let fileA = "";

beforeAll(async () => {
  A = await videoWorld("vna");
  B = await videoWorld("vnb");
  for (const w of [A, B]) for (const k of FLAGS) await setTenantFlag(w.tenantId, k, true);
  const coach = { ...A.coach, tenantID: A.tenantId };
  matchA = (
    await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: A.fixtureId },
      { authData: A.coach },
    )
  ).id;
  await startWorkflow(
    coach,
    matchA,
    await coachedFixture(coach, A.fixtureId),
    new LocalFakeRunner(),
  );
  fileA = await recording(A.coach, A.tenantId);
  await video_analysis.setVideoMatchNote(
    { idempotencyKey: idem(), id: matchA, fileId: fileA },
    { authData: A.coach },
  );
});
afterAll(async () => {
  for (const w of [A, B]) for (const k of FLAGS) await setTenantFlag(w.tenantId, k, null);
});

describe("pass map and spoken note isolation", () => {
  it("B can't map, read, play, replace or remove A's, whoever B is", async () => {
    const bFile = await recording(B.coach, B.tenantId);
    for (const who of [B.coach, B.owner]) {
      const as = { authData: who };
      expect(await code(video_analysis.videoPassMap({ id: matchA }, as))).toBe("not_found");
      expect(await code(video_analysis.videoMatchNote({ id: matchA }, as))).toBe("not_found");
      expect(await code(video_analysis.playVideoMatchNote({ id: matchA }, as))).toBe("not_found");
      expect(
        await code(
          video_analysis.setVideoMatchNote(
            { idempotencyKey: idem(), id: matchA, fileId: bFile },
            as,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(video_analysis.removeVideoMatchNote({ idempotencyKey: idem(), id: matchA }, as)),
      ).toBe("not_found");
      // A's file id is no key either: B can't keep A's recording with a match of B's own.
      expect(
        await code(
          files.ownedFileUrl({ fileId: fileA, ownerId: matchA, purpose: MATCH_NOTE_PURPOSE }, as),
        ),
      ).toBe("not_found");
    }
    // A still has its note, untouched, and its map.
    expect(
      (await video_analysis.videoMatchNote({ id: matchA }, { authData: A.coach })).note,
    ).not.toBeNull();
    expect(
      (await video_analysis.videoPassMap({ id: matchA }, { authData: A.coach })).totals.events,
    ).toBeGreaterThan(0);
  });

  it("B's own coach can't keep a recording of A's against B's own match either", async () => {
    const matchB = (
      await video_analysis.createVideoMatch(
        { idempotencyKey: idem(), fixtureId: B.fixtureId },
        { authData: B.coach },
      )
    ).id;
    expect(
      await code(
        video_analysis.setVideoMatchNote(
          { idempotencyKey: idem(), id: matchB, fileId: fileA },
          { authData: B.coach },
        ),
      ),
    ).toBe("not_found");
  });

  it("withTenant sees only the caller's rows", async () => {
    const orm = await getOrm();
    expect(
      await withTenant(orm, { tenantID: B.tenantId }, (em) => em.count(VideoMatchNoteRow, {})),
    ).toBe(0);
    expect(
      await withTenant(orm, { tenantID: A.tenantId }, (em) => em.count(VideoMatchNoteRow, {})),
    ).toBe(1);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    // A has a row, so the zero below is RLS, not an empty table.
    const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM video_match_notes`),
    );
    expect(Number(mine[0]?.n)).toBeGreaterThan(0);
    const none = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM video_match_notes`),
    );
    expect(Number(none[0]?.n)).toBe(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(VideoMatchNoteRow, {})).rejects.toThrow(/tenant/);
  });

  it("B cannot write a row into A's academy, nor change or delete A's (RLS)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO video_match_notes (id, tenant_id, match_id, file_id, duration_s, recorded_by, recorded_at)
           VALUES (gen_random_uuid(), ?, ?, gen_random_uuid(), 10, gen_random_uuid(), now())`,
          [fromPublicId("tenant", A.tenantId), fromPublicId("videoMatch", matchA)],
        ),
      ),
    ).rejects.toThrow();
    // B's UPDATE and DELETE of A's note touch nothing.
    await withTenant(orm, { tenantID: B.tenantId }, async (em) => {
      await em.execute(`UPDATE video_match_notes SET duration_s = 299`, [], "run");
      await em.execute(`DELETE FROM video_match_notes`, [], "run");
    });
    const note = await video_analysis.videoMatchNote({ id: matchA }, { authData: A.coach });
    expect(note.note).toMatchObject({ durationS: 42 });
  });
});
