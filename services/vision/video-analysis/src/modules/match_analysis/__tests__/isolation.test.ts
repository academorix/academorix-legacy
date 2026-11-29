import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1, type VideoResultV1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import { coachedFixture } from "../services/access";
import {
  VideoMatchRow,
  VideoTrackHeatmapRow,
  VideoTrackIdentityRow,
  VideoTrackPathRow,
  VideoVenueCalibrationRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { startWorkflow } from "../services/pipeline";
import type { VideoJobRunner } from "../services/runner";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * Tenant isolation for video-analysis (security-tenancy-isolation-test): academy B can't list,
 * read, update or delete academy A's matches, identities or summaries, nor (wave 2) A's venue
 * calibration, heat maps or moments; client-supplied ids from another academy answer not_found;
 * every tenant-owned table is RLS fail-closed, and holds rows here so the zero means something.
 */

/** Wave 2 flags, on for both academies so a not_found is the tenant rule, not a flag. */
const W2_FLAGS = ["video.analysis.playerStats", "video.analysis.calibration", "video.studioMoment"];
const TENANT_TABLES = [
  "video_matches",
  "video_jobs",
  "video_track_identities",
  "video_events",
  "video_player_metrics",
  "video_track_heatmaps",
  "video_venue_calibrations",
  "video_track_paths",
];
const corners = [
  { landmark: "corner_far_left", u: 0.1, v: 0.3 },
  { landmark: "corner_far_right", u: 0.9, v: 0.3 },
  { landmark: "corner_near_right", u: 1, v: 0.9 },
  { landmark: "corner_near_left", u: 0, v: 0.9 },
];

/** The fake result (paths included) plus a heat map per metric track. */
function withHeatmaps(): VideoResultV1 {
  const r: VideoResultV1 = structuredClone(VIDEO_FAKE_RESULT_V1);
  const tracks = [...new Set(r.metrics.map((m) => m.trackId))];
  r.heatmaps = tracks.map((t) => ({ trackId: t, cols: 2, rows: 2, cells: [400, 300, 200, 100] }));
  return r;
}
const stubRunner: VideoJobRunner = {
  name: "fake",
  needsLocalVideo: false,
  run: () => Promise.resolve({ kind: "done", result: withHeatmaps() }),
};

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
  for (const w of [A, B])
    for (const k of ["video.analysis", ...W2_FLAGS]) await setTenantFlag(w.tenantId, k, true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: A.fixtureId },
    { authData: A.coach },
  );
  matchA = m.id;
  // The job straight through the runner seam (this file never reads the runner flag).
  const coach = A.coach as AuthData & { tenantID: string };
  await startWorkflow(coach, matchA, await coachedFixture(coach, A.fixtureId), stubRunner);
  await video_analysis.setMatchCalibration(
    { idempotencyKey: idem(), id: matchA, points: corners },
    { authData: A.coach },
  );
});
afterAll(async () => {
  for (const w of [A, B])
    for (const k of ["video.analysis", ...W2_FLAGS]) await setTenantFlag(w.tenantId, k, null);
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

  it("B can't read or change A's calibration, nor read or open A's moments", async () => {
    for (const b of [{ authData: B.coach }, { authData: B.owner }]) {
      expect(await code(video_analysis.matchCalibration({ id: matchA }, b))).toBe("not_found");
      expect(
        await code(
          video_analysis.setMatchCalibration(
            {
              idempotencyKey: idem(),
              id: matchA,
              points: corners,
              pitch: { lengthM: 90, widthM: 60 },
            },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(await code(video_analysis.matchMoment({ id: matchA, tMs: 125_000 }, b))).toBe(
        "not_found",
      );
      expect(
        await code(
          video_analysis.openMomentInStudio(
            { idempotencyKey: idem(), id: matchA, tMs: 125_000, title: "Match moment 02:05" },
            b,
          ),
        ),
      ).toBe("not_found");
    }
    // A still has its calibration as A's coach saved it, and its moment.
    const cal = await video_analysis.matchCalibration({ id: matchA }, { authData: A.coach });
    expect(cal.calibration?.points).toHaveLength(4);
    expect(cal.calibration?.setByMe).toBe(true);
    const at = await video_analysis.matchMoment(
      { id: matchA, tMs: 125_000 },
      { authData: A.coach },
    );
    expect(at.placements.length).toBeGreaterThan(0);
    // B's own calibration list is empty (one row per venue and academy).
    expect(
      await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
        em.count(VideoVenueCalibrationRow, {}),
      ),
    ).toBe(0);
  });

  it("B can't read or edit A's events, nor cancel, retry or upload A's match", async () => {
    const [ev] = (await video_analysis.videoEvents({ id: matchA }, { authData: A.coach })).events;
    expect(ev, "A's run has events").toBeDefined();
    for (const b of [{ authData: B.coach }, { authData: B.owner }]) {
      expect(await code(video_analysis.videoEvents({ id: matchA }, b))).toBe("not_found");
      expect(
        await code(
          video_analysis.addVideoEvent(
            {
              idempotencyKey: idem(),
              id: matchA,
              kind: "pass",
              tMs: 1000,
              trackId: null,
              xM: 10,
              yM: 10,
            },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          video_analysis.updateVideoEvent(
            { idempotencyKey: idem(), id: matchA, eventId: ev!.id, tMs: 1 },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          video_analysis.removeVideoEvent(
            { idempotencyKey: idem(), id: matchA, eventId: ev!.id },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          video_analysis.restoreVideoEvent(
            { idempotencyKey: idem(), id: matchA, eventId: ev!.id },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(video_analysis.cancelMatchAnalysis({ idempotencyKey: idem(), id: matchA }, b)),
      ).toBe("not_found");
      expect(
        await code(video_analysis.retryMatchAnalysis({ idempotencyKey: idem(), id: matchA }, b)),
      ).toBe("not_found");
      expect(
        await code(
          video_analysis.requestMatchUpload(
            {
              idempotencyKey: idem(),
              id: matchA,
              name: "x.mp4",
              mime: "video/mp4",
              sizeBytes: 2048,
            },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchA }, b)),
      ).toBe("not_found");
    }
    // A's event is untouched: not edited, not removed.
    const after = (await video_analysis.videoEvents({ id: matchA }, { authData: A.coach })).events;
    expect(after.find((e) => e.id === ev!.id)).toMatchObject({ tMs: ev!.tMs, source: ev!.source });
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
    // The wave 2 tables: heat maps, position paths, venue calibrations.
    const counts = (tenantID: string) =>
      withTenant(orm, { tenantID }, async (em) => [
        await em.count(VideoTrackHeatmapRow, {}),
        await em.count(VideoTrackPathRow, {}),
        await em.count(VideoVenueCalibrationRow, {}),
      ]);
    expect(await counts(B.tenantId)).toEqual([0, 0, 0]);
    expect((await counts(A.tenantId)).every((n) => n > 0)).toBe(true);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    for (const table of TENANT_TABLES) {
      // A has rows in every table, so a zero below is RLS, not an empty table.
      const mine = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM ${table}`),
      );
      expect({ table, rows: Number(mine[0]!.n) > 0 }).toEqual({ table, rows: true });
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM ${table}`),
      );
      expect({ table, n: Number(n[0]!.n) }).toEqual({ table, n: 0 });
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
          // Every NOT NULL column is named (`source` has no default since migration 9), so the
          // only thing that can refuse this row is the tenant policy.
          `INSERT INTO video_events (id, tenant_id, match_id, job_id, kind, t_ms, track_id, x_m, y_m, confidence, source)
           VALUES (gen_random_uuid(), ?, ?, gen_random_uuid(), 'pass', 0, NULL, 0, 0, 1, 'detected')`,
          [fromPublicId("tenant", A.tenantId), fromPublicId("videoMatch", matchA)],
        ),
      ),
    ).rejects.toThrow();
    const tenantA = fromPublicId("tenant", A.tenantId);
    const matchRow = fromPublicId("videoMatch", matchA);
    for (const [sql, params] of [
      [
        `INSERT INTO video_track_paths (id, tenant_id, match_id, job_id, track_id, step_ms, xy)
         VALUES (gen_random_uuid(), ?, ?, gen_random_uuid(), 't99', 1000, '[]'::jsonb)`,
        [tenantA, matchRow],
      ],
      [
        `INSERT INTO video_track_heatmaps (id, tenant_id, match_id, job_id, track_id, grid_cols, grid_rows, cells)
         VALUES (gen_random_uuid(), ?, ?, gen_random_uuid(), 't99', 2, 2, '[1,2,3,4]'::jsonb)`,
        [tenantA, matchRow],
      ],
      [
        `INSERT INTO video_venue_calibrations (id, tenant_id, venue_key, venue_label, sport_key, points, pitch_length_m, pitch_width_m, set_by, set_at)
         VALUES (gen_random_uuid(), ?, 'elsewhere', 'Elsewhere', 'football', '[]'::jsonb, 60, 40, gen_random_uuid(), now())`,
        [tenantA],
      ],
    ] as const)
      await expect(
        withTenant(orm, { tenantID: B.tenantId }, (em) => em.execute(sql, [...params])),
      ).rejects.toThrow();
    // B's UPDATE of A's calibration touches nothing.
    await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute(`UPDATE video_venue_calibrations SET venue_label = 'taken'`, [], "run"),
    );
    const cal = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.find(VideoVenueCalibrationRow, {}),
    );
    expect(cal.map((c) => c.venueLabel)).not.toContain("taken");
  });
});
