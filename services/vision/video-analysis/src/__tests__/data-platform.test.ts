// Academorix file contract:
// Purpose: proves the Vision data platform (ACA-2834, ADR 0080) end to end: behind its flag; windows, edges and network numbers for our side's tracks only; aggregates from consented, linked players of approved matches answering the boards in under 100 ms; text search answering cited moments, text only; a consent withdrawal erasing the athlete from aggregates, edges, search entries and the tracking file (rewritten, or deleted when it can't be); a rewrite or recompute result kept only within the rules; and tenant isolation of every new table.
// Boundary: encore test world of video-analysis with the fake runner (no provider, no GPU, no Cloud Run job, so a rewrite owed falls back to deleting the file; only the recompute test puts a fake Doha CPU job in place, for the tick that asks for the next recompute); nothing here carries a frame, a face or an image vector.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_TRACKING_RESULT_V1, type VideoTrackingResultV1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safety, video_analysis } from "~encore/clients";

import { idem } from "../../../../platform/service-kit/testing";
import { storeUpload } from "../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../platform/files/src/modules/files/__tests__/upload-token";
import { coachedFixture } from "../modules/match_analysis/services/access.service";
import {
  FAKE_CLOUD_RUN_TARGET,
  FakeCloudRunClient,
} from "../modules/cloudrun/functions/cloudrun-client.function";
import { setCloudRunRuntimeForTests } from "../modules/cloudrun/services/cloudrun-config.service";
import {
  rebuildSeason,
  refreshMatchAggregates,
} from "../modules/video_analysis/functions/aggregates";
import { VideoJobRow, VideoMatchRow, VideoTrackIdentityRow } from "../database/entities/entities";
import { onConsentChanged } from "../modules/match_analysis/actions/internal.action";
import { getOrm } from "../database/orm";
import { inTenant, jobSpecFor } from "../modules/match_analysis/services/pipeline.service";
import {
  VideoNetworkMetricRow,
  VideoPassEdgeRow,
  VideoPlayerAggregateRow,
  VideoPlayerWindowAggregateRow,
  VideoSearchEntryRow,
  VideoSeasonAggregateRow,
  VideoTeamAggregateRow,
  VideoTogetherEdgeRow,
  VideoTrackingStoreRow,
  VideoWindowMetricRow,
} from "../modules/video_analysis/functions/platform-entities";
import type { VideoJobRunner } from "../modules/match_analysis/services/runner.service";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";
import {
  eraseAthleteFromPlatform,
  failTrackingJob,
  loadTrackingResult,
  recomputeFromSample,
  tickTrackingStore,
} from "../modules/video_analysis/functions/tracking-jobs";
import { REWRITE_GRACE_MS, rewriteSpec } from "../modules/video_analysis/functions/tracking-rules";
import { markTrackingDrops } from "../modules/video_analysis/functions/tracking-store";

/*
 * The fake result's home tracks are ours (t1 = shirt 1 = P0, no consent; t2 = shirt 4 = P3,
 * consented; t3..t6 the rest); t7..t12 are the other side and t13 the referee. The fake runner writes
 * no tracking file, so the shared sample results stand in for windows, edges and network numbers, and
 * a tracking record is made by hand where a test needs one (its file id names no stored file: the
 * strict removal finds nothing and succeeds).
 */

const FLAG = "video.analysis.dataPlatform";
const MATCH_DATA = "video.analysis.matchData";

let w: VideoWorld;
let w2: VideoWorld;
let matchId = "";
const as = () => ({ authData: w.coach });
const coach = () => ({ ...w.coach, tenantID: w.tenantId });

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
      return e.code;
    return String(e);
  }
};

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`missing ${what}`);
  return value;
}

const remoteStub: VideoJobRunner = {
  name: "cloudrun",
  needsLocalVideo: false,
  run: () => Promise.resolve({ kind: "submitted", externalId: "x" }),
};

type Em = Parameters<Parameters<typeof inTenant>[1]>[0];
const inW = <T>(fn: (em: Em) => Promise<T>) => inTenant(w.tenantId, fn);
const inW2 = <T>(fn: (em: Em) => Promise<T>) => inTenant(w2.tenantId, fn);

async function analysedMatch(world: VideoWorld, fixtureId: string): Promise<string> {
  const who = { authData: world.coach };
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, who);
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    who,
  );
  for (const p of up.parts) {
    const res = await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
    if (res.status !== 200) throw new Error(`part upload answered ${res.status}`);
  }
  const done = await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, who);
  if (done.status !== "review") throw new Error(`the fake run left the match ${done.status}`);
  return m.id;
}

/** A tracking record for the match, as a remote job would have left it. */
async function storeRecord(
  over: Partial<{ state: string; dropTracks: string[]; due: Date | null }> = {},
) {
  const now = new Date();
  return inTenant(w.tenantId, async (em) => {
    await em.nativeDelete(VideoTrackingStoreRow, { matchId });
    const job = must(
      await em.findOne(VideoJobRow, { matchId, kind: "match" }, { orderBy: { createdAt: "desc" } }),
      "the match job",
    );
    const row = em.create(VideoTrackingStoreRow, {
      id: newPublicId("videoTrackingStore"),
      tenantId: w.tenantId,
      matchId,
      fileId: newPublicId("file"),
      sourceJobId: job.id,
      state: over.state ?? "stored",
      rowCount: 40_800,
      sizeBytes: 1_000_000,
      trackIds: [
        "ball",
        "t1",
        "t10",
        "t11",
        "t12",
        "t13",
        "t2",
        "t3",
        "t4",
        "t5",
        "t6",
        "t7",
        "t8",
        "t9",
      ],
      dropTracks: over.dropTracks ?? [],
      rewriteJobId: null,
      rewriteAttempts: 0,
      rewriteDueAt: over.due ?? null,
      recomputeWanted: false,
      recomputeJobId: null,
      recomputeAttempts: 0,
      recomputedAt: null,
      expiresAt: new Date(now.getTime() + 30 * 86_400_000),
      deletedReason: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
    return row;
  });
}

/** A running tracking job of the record, with its spec. */
async function trackingJob(storeId: string, workerSpec: Record<string, unknown>) {
  return inTenant(w.tenantId, async (em) => {
    const j = em.create(VideoJobRow, {
      id: newPublicId("videoJob"),
      tenantId: w.tenantId,
      matchId,
      kind: "tracking",
      ownerId: storeId,
      stage: "frames",
      status: "running",
      attempts: 1,
      runner: "cloudrun",
      gpuSeconds: 0,
      credits: 0,
      footageSeconds: 0,
      footageMinutes: 0,
      errorCode: null,
      createdAt: new Date(),
      startedAt: new Date(),
      finishedAt: null,
      externalId: "exec-1",
      startedBy: w.coach.userID,
      deadlineAt: null,
      workerSpec,
      rosterSnapshot: null,
      outputsClearedAt: null,
      blurId: null,
      blurVersion: null,
      consentRecord: null,
      consentReadAt: null,
    });
    await em.flush();
    return j;
  });
}

beforeAll(async () => {
  w = await videoWorld("vdp");
  w2 = await videoWorld("vdp2");
  for (const t of [w.tenantId, w2.tenantId]) {
    await setTenantFlag(t, "video.analysis", true);
    await setTenantFlag(t, MATCH_DATA, true);
  }
  await setTenantFlag(w.tenantId, FLAG, true);
  matchId = await analysedMatch(w, w.fixtureId);
});
afterAll(async () => {
  for (const t of [w.tenantId, w2.tenantId])
    for (const k of ["video.analysis", MATCH_DATA, FLAG]) await setTenantFlag(t, k, null);
});

describe("video.analysis.dataPlatform off", () => {
  it("every endpoint is not_found and the job spec asks for no tracking file", async () => {
    const other = await analysedMatch(w2, w2.fixtureId);
    const who = { authData: w2.coach };
    for (const call of [
      video_analysis.videoMatchAnalytics({ id: other }, who),
      video_analysis.recomputeVideoMatch({ idempotencyKey: idem(), id: other }, who),
      video_analysis.videoTeamAnalytics({ teamId: w2.u10.id }, who),
      video_analysis.searchVideoMoments({ teamId: w2.u10.id, q: "pass" }, who),
    ])
      expect(await code(call)).toBe("not_found");
    const fixture = await coachedFixture({ ...w2.coach, tenantID: w2.tenantId }, w2.fixtureId);
    const spec = await jobSpecFor(
      { ...w2.coach, tenantID: w2.tenantId },
      "vjb_x",
      { id: other, objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      fixture,
      remoteStub,
    );
    expect("trackingStore" in spec).toBe(false);
    // Nothing was written for that academy's match.
    const rows = await inW2(async (em) => ({
      windows: await em.count(VideoWindowMetricRow, {}),
      entries: await em.count(VideoSearchEntryRow, {}),
    }));
    expect(rows).toEqual({ windows: 0, entries: 0 });
  });
});

describe("video.analysis.dataPlatform on", () => {
  it("a remote job is asked for the tracking file; the fake and local runners never are", async () => {
    const fixture = await coachedFixture(coach(), w.fixtureId);
    const m = {
      id: matchId,
      objectKey: "k",
      durationS: 600,
      sportKey: "football",
      teamSide: "home",
    };
    const remote = await jobSpecFor(coach(), "vjb_x", m, fixture, remoteStub);
    expect(remote.trackingStore).toBe(true);
    const local = await jobSpecFor(coach(), "vjb_x", m, fixture, { ...remoteStub, name: "rfdetr" });
    expect("trackingStore" in local).toBe(false);
  });

  it("after the fake analysis: the shared windows, edges and network numbers for our side's tracks only", async () => {
    const ours = new Set(["t1", "t2", "t3", "t4", "t5", "t6"]);
    const rows = await inW(async (em) => ({
      windows: await em.find(VideoWindowMetricRow, { matchId }),
      passes: await em.find(VideoPassEdgeRow, { matchId }),
      together: await em.find(VideoTogetherEdgeRow, { matchId }),
      network: await em.find(VideoNetworkMetricRow, { matchId }),
    }));
    expect(rows.windows.length).toBeGreaterThan(0);
    expect(rows.windows.every((r) => ours.has(r.trackId) && r.source === "sample")).toBe(true);
    expect(rows.passes.every((e) => ours.has(e.fromTrackId) && ours.has(e.toTrackId))).toBe(true);
    expect(rows.together.every((e) => ours.has(e.aTrackId) && ours.has(e.bTrackId))).toBe(true);
    expect(rows.network.every((n) => !n.trackId || ours.has(n.trackId))).toBe(true);
    const a = await video_analysis.videoMatchAnalytics({ id: matchId }, as());
    expect(a.source).toBe("sample");
    expect(a.trackingStore).toBeNull();
    expect(a.tracks.map((t) => t.trackId).sort()).toEqual([...ours].sort());
    // Nobody is linked yet: no athlete in the read.
    expect(a.tracks.every((t) => t.athleteId === null)).toBe(true);
  });

  it("search answers cited moments: the match, the fixture and the window to play", async () => {
    const r = await video_analysis.searchVideoMoments({ teamId: w.u10.id, q: "sprint" }, as());
    expect(r.results.length).toBeGreaterThan(0);
    const top = must(r.results[0], "a result");
    expect(top).toMatchObject({ matchId, fixtureId: w.fixtureId, sourceKind: "event" });
    expect(top.text).toContain("sprint");
    expect(top.durationMs).toBe(12_000);
    expect(top.tMs).toBeGreaterThanOrEqual(0);
    // A coach's own note is found too, and cites its own window.
    const tag = await video_analysis.createVideoTag(
      { idempotencyKey: idem(), id: matchId, name: "Overlaps" },
      as(),
    );
    const mark = await video_analysis.addVideoTagMark(
      {
        idempotencyKey: idem(),
        id: matchId,
        tagId: tag.id,
        tMs: 30_000,
        durationMs: 8000,
        trackId: "t2",
        note: "great overlap run down the left",
      },
      as(),
    );
    const found = await video_analysis.searchVideoMoments(
      { teamId: w.u10.id, q: "overlap run" },
      as(),
    );
    expect(must(found.results[0], "the mark")).toMatchObject({
      sourceKind: "tag_mark",
      sourceId: mark.id,
      tMs: 30_000,
      durationMs: 8000,
    });
    // One match only, and a playlist title.
    await video_analysis.createVideoPlaylist(
      { idempotencyKey: idem(), id: matchId, title: "Left side overloads", markIds: [mark.id] },
      as(),
    );
    const lists = await video_analysis.searchVideoMoments(
      { teamId: w.u10.id, q: "overloads", matchId },
      as(),
    );
    expect(lists.results.some((x) => x.sourceKind === "playlist")).toBe(true);
  });

  it("text only: an image, a base64 blob or no word is refused; every stored vector is a 256-wide text vector", async () => {
    for (const q of [
      `data:image/png;base64,${"iVBORw0KGgo".repeat(20)}`,
      "A".repeat(150),
      "· · ·",
      "x".repeat(201),
    ])
      expect(await code(video_analysis.searchVideoMoments({ teamId: w.u10.id, q }, as()))).toBe(
        "invalid_argument",
      );
    const stored = await inW((em) =>
      em.execute<{ embedder: string; dims: number; kind: string }[]>(
        "SELECT embedder, vector_dims(text_embedding) AS dims, source_kind AS kind FROM video_search_entries",
      ),
    );
    expect(stored.length).toBeGreaterThan(0);
    for (const s of stored) {
      expect(s.embedder).toBe("hash-256-v1");
      expect(Number(s.dims)).toBe(256);
      expect(["event", "tag_mark", "playlist", "playlist_item"]).toContain(s.kind);
    }
  });

  it("approval: aggregates from consented, linked players only; the team sums them; the season counts it", async () => {
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: "t2", athleteId: must(w.p[3], "P3") },
      as(),
    );
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    const rows = await inW(async (em) => ({
      players: await em.find(VideoPlayerAggregateRow, { matchId }),
      team: await em.find(VideoTeamAggregateRow, { matchId }),
      season: await em.find(VideoSeasonAggregateRow, { teamId: w.u10.id }),
    }));
    expect(new Set(rows.players.map((r) => String(r.athleteId)))).toEqual(new Set([w.p[3]]));
    expect(rows.players.some((r) => r.period === 0 && r.metric === "distance_m")).toBe(true);
    const teamDistance = must(
      rows.team.find((r) => r.period === 0 && r.metric === "distance_m"),
      "the team's distance",
    );
    const p3Distance = must(
      rows.players.find((r) => r.period === 0 && r.metric === "distance_m"),
      "P3's distance",
    );
    // P0 (no consent) was excluded: the team's figure is P3's alone.
    expect(teamDistance.players).toBe(1);
    expect(teamDistance.value).toBe(p3Distance.value);
    expect(rows.season.some((r) => String(r.athleteId) === w.p[3] && r.matches === 1)).toBe(true);
    expect(rows.season.some((r) => r.athleteId === null && r.metric === "distance_m")).toBe(true);
    // The boards read them; a player appears while consented.
    const team = await video_analysis.videoTeamAnalytics({ teamId: w.u10.id }, as());
    expect(team.players.every((r) => r.athleteId === w.p[3])).toBe(true);
    const player = await video_analysis.videoAthleteAnalytics(
      { athleteId: must(w.p[3], "P3"), teamId: w.u10.id },
      as(),
    );
    expect(player.matches.some((r) => r.matchId === matchId)).toBe(true);
    // P0 has no consent: their board does not exist.
    expect(
      await code(
        video_analysis.videoAthleteAnalytics(
          { athleteId: must(w.p[0], "P0"), teamId: w.u10.id },
          as(),
        ),
      ),
    ).toBe("not_found");
  });

  it("each board's query answers in under 100 ms over a full season", async () => {
    // A season (2024/25) of 60 approved matches for this team, 16 players, 10 metrics, 3 periods and
    // 12 windows a match: more than a team plays (the ADR plans 20 to 40).
    const season = "2024/25";
    const p3 = must(w.p[3], "P3");
    await inW(async (em) => {
      await em.execute(
        `INSERT INTO video_matches
           (id, tenant_id, fixture_id, team_id, sport_key, team_side, starts_at, status, video_state,
            created_by, created_at)
         SELECT gen_random_uuid(), m.tenant_id, gen_random_uuid(), m.team_id, m.sport_key, m.team_side,
                timestamptz '2024-09-01' + (g || ' days')::interval, 'approved', 'purged',
                m.created_by, now()
           FROM video_matches m, generate_series(1, 60) g
          WHERE m.id = ?`,
        [fromPublicId("videoMatch", matchId)],
      );
      await em.execute(
        `CREATE TEMP TABLE vdp_athletes ON COMMIT DROP AS
           SELECT ?::uuid AS athlete_id UNION ALL SELECT gen_random_uuid() FROM generate_series(1, 15)`,
        [fromPublicId("athlete", p3)],
      );
      const seeded = `SELECT id, tenant_id, team_id FROM video_matches
                        WHERE team_id = ? AND starts_at >= '2024-07-01' AND starts_at < '2025-07-01'`;
      const team = fromPublicId("team", w.u10.id);
      await em.execute(
        `INSERT INTO video_agg_player_match
           (id, tenant_id, match_id, team_id, season_key, athlete_id, sample, period, metric, value, confidence, refreshed_at)
         SELECT gen_random_uuid(), m.tenant_id, m.id, m.team_id, ?, a.athlete_id, false, p, 'metric_' || k, k * 10.0, 0.9, now()
           FROM (${seeded}) m, vdp_athletes a, generate_series(0, 2) p, generate_series(1, 10) k`,
        [season, team],
      );
      await em.execute(
        `INSERT INTO video_agg_player_window
           (id, tenant_id, match_id, team_id, season_key, athlete_id, sample, start_ms, metric, value, confidence, refreshed_at)
         SELECT gen_random_uuid(), m.tenant_id, m.id, m.team_id, ?, a.athlete_id, false, s * 300000, 'metric_' || k, k, 0.9, now()
           FROM (${seeded}) m, vdp_athletes a, generate_series(0, 11) s, generate_series(1, 4) k`,
        [season, team],
      );
      await em.execute(
        `INSERT INTO video_agg_team_match
           (id, tenant_id, match_id, team_id, season_key, sample, period, metric, value, players, refreshed_at)
         SELECT gen_random_uuid(), m.tenant_id, m.id, m.team_id, ?, false, p, 'metric_' || k, k * 160.0, 16, now()
           FROM (${seeded}) m, generate_series(0, 2) p, generate_series(1, 10) k`,
        [season, team],
      );
      await rebuildSeason(em, w.u10.id, season);
    });
    const someMatch = await inW(async (em) =>
      must(
        await em.findOne(VideoTeamAggregateRow, { teamId: w.u10.id, seasonKey: season }),
        "a seeded match",
      ),
    );
    const timed = async (fn: () => Promise<unknown>) => {
      const t0 = performance.now();
      await fn();
      return performance.now() - t0;
    };
    // The very reads the boards make (platform-api.ts), each on its own.
    const ms = await inW(async (em) => [
      await timed(() => em.find(VideoSeasonAggregateRow, { teamId: w.u10.id, seasonKey: season })),
      await timed(() =>
        em.find(VideoTeamAggregateRow, { teamId: w.u10.id, seasonKey: season, period: 0 }),
      ),
      await timed(() =>
        em.find(VideoSeasonAggregateRow, { athleteId: p3, teamId: w.u10.id, seasonKey: season }),
      ),
      await timed(() =>
        em.find(VideoPlayerAggregateRow, {
          athleteId: p3,
          teamId: w.u10.id,
          seasonKey: season,
          period: 0,
        }),
      ),
      await timed(() =>
        em.find(VideoPlayerWindowAggregateRow, {
          athleteId: p3,
          teamId: w.u10.id,
          seasonKey: season,
          matchId: someMatch.matchId,
        }),
      ),
    ]);
    for (const t of ms) expect(t).toBeLessThan(100);
    const counts = await inW(async (em) => ({
      season: await em.count(VideoSeasonAggregateRow, { teamId: w.u10.id, seasonKey: season }),
      matches: await em.count(VideoTeamAggregateRow, {
        teamId: w.u10.id,
        seasonKey: season,
        period: 0,
      }),
    }));
    expect(counts).toEqual({ season: 170, matches: 600 });
    // The seeded season goes again (its matches and, by cascade, their rows).
    await inW(async (em) => {
      await em.execute(
        "DELETE FROM video_matches WHERE team_id = ? AND starts_at >= '2024-07-01' AND starts_at < '2025-07-01'",
        [fromPublicId("team", w.u10.id)],
      );
      await rebuildSeason(em, w.u10.id, season);
    });
  });

  it("a recompute's result is kept only for the tracks we may still report", async () => {
    const s = await storeRecord();
    const job = await trackingJob(String(s.id), {
      jobId: String(s.id),
      op: "recompute",
      keepTracks: ["t2", "t3", "t4"],
      dropTracks: [],
    });
    const sample: VideoTrackingResultV1 = structuredClone(VIDEO_FAKE_TRACKING_RESULT_V1.home);
    // The load is followed by the tick, which asks for the recompute now wanted. With no Doha CPU job
    // in the environment the tick drops the want (nothing could ever run it), so a fake job is in
    // place for this load only; the rest of the file keeps none.
    setCloudRunRuntimeForTests({
      client: new FakeCloudRunClient(),
      target: FAKE_CLOUD_RUN_TARGET,
      secret: "test-video-callback-secret-data-platform",
      callbackUrl: "https://api.example.test/video/worker/callback",
    });
    try {
      expect(await loadTrackingResult(w.tenantId, job, { ...sample })).toBeNull();
    } finally {
      setCloudRunRuntimeForTests(undefined);
    }
    const kept = await inW(async (em) => ({
      windows: await em.find(VideoWindowMetricRow, { matchId }),
      network: await em.count(VideoNetworkMetricRow, { matchId }),
      store: await em.findOneOrFail(VideoTrackingStoreRow, { matchId }),
    }));
    // Approved: only P3's track (t2) is kept; the keep set changed, so no team or network numbers.
    expect(new Set(kept.windows.map((r) => r.trackId))).toEqual(new Set(["t2"]));
    expect(kept.windows.every((r) => r.source === "worker")).toBe(true);
    expect(kept.network).toBe(0);
    expect(kept.store.recomputeWanted).toBe(true);
    // A result with an athlete id in it is refused outright.
    expect(await loadTrackingResult(w.tenantId, job, { ...sample, athleteId: "ath_x" })).toBe(
      "invalid_result",
    );
  });

  it("a rewrite that keeps a dropped track is refused; one whose new file can't be stored closes the record", async () => {
    const s = await storeRecord({
      state: "rewrite_pending",
      dropTracks: ["t3"],
      due: new Date(Date.now() + REWRITE_GRACE_MS),
    });
    const job = await trackingJob(String(s.id), rewriteSpec(String(s.id), ["t3"]));
    const file = { rows: 100, bytes: 100, sha256: "a".repeat(64) };
    const keepsIt = {
      schemaVersion: 1,
      kind: "tracking",
      op: "rewrite",
      file: { ...file, trackIds: ["ball", "t2", "t3"] },
      droppedTracks: [],
    };
    expect(await loadTrackingResult(w.tenantId, job, keepsIt)).toBe("invalid_result");
    const ok = {
      schemaVersion: 1,
      kind: "tracking",
      op: "rewrite",
      file: { ...file, trackIds: ["ball", "t2"] },
      droppedTracks: ["t3"],
    };
    // The job left no tracking.parquet: the old file is removed, the new one can't be stored, so the
    // record closes (the match keeps its numbers, loses the recompute).
    expect(await loadTrackingResult(w.tenantId, job, ok)).toBeNull();
    const after = await inW((em) => em.findOneOrFail(VideoTrackingStoreRow, { matchId }));
    expect(after).toMatchObject({
      state: "deleted",
      fileId: null,
      deletedReason: "rewrite_failed",
    });
  });

  it("a withdrawal marks the file for a rewrite within 24 hours; a failed rewrite is counted", async () => {
    const s = await storeRecord();
    const marked = await inTenant(w.tenantId, (em) =>
      markTrackingDrops(em, matchId, ["t2", "t99"]),
    );
    expect(marked).toBe(true);
    const row = await inW((em) => em.findOneOrFail(VideoTrackingStoreRow, { matchId }));
    expect(row.state).toBe("rewrite_pending");
    expect(row.dropTracks).toEqual(["t2"]);
    const due = must(row.rewriteDueAt, "the deadline").getTime();
    expect(due - Date.now()).toBeLessThanOrEqual(REWRITE_GRACE_MS);
    const job = await trackingJob(String(s.id), rewriteSpec(String(s.id), ["t2"]));
    await failTrackingJob(w.tenantId, job, "worker_failed");
    const counted = await inW((em) => em.findOneOrFail(VideoTrackingStoreRow, { matchId }));
    expect(counted).toMatchObject({
      state: "rewrite_pending",
      rewriteAttempts: 1,
      rewriteJobId: null,
    });
    // The next tick: no Doha CPU job in this environment, so the whole file goes (fail closed).
    await tickTrackingStore(w.tenantId, matchId);
    const closed = await inW((em) => em.findOneOrFail(VideoTrackingStoreRow, { matchId }));
    expect(closed).toMatchObject({
      state: "deleted",
      fileId: null,
      deletedReason: "rewrite_unavailable",
    });
  });

  it("a rewrite past its deadline deletes the file, and so does the flag switched off", async () => {
    await storeRecord({
      state: "rewrite_pending",
      dropTracks: ["t1"],
      due: new Date(Date.now() - 1000),
    });
    await tickTrackingStore(w.tenantId, matchId);
    expect(await inW((em) => em.findOneOrFail(VideoTrackingStoreRow, { matchId }))).toMatchObject({
      state: "deleted",
      deletedReason: "rewrite_overdue",
    });
    await storeRecord({
      state: "rewrite_pending",
      dropTracks: ["t1"],
      due: new Date(Date.now() + REWRITE_GRACE_MS),
    });
    await setTenantFlag(w.tenantId, FLAG, false);
    await tickTrackingStore(w.tenantId, matchId);
    await setTenantFlag(w.tenantId, FLAG, true);
    expect(await inW((em) => em.findOneOrFail(VideoTrackingStoreRow, { matchId }))).toMatchObject({
      state: "deleted",
      deletedReason: "flag_off",
    });
  });

  it("a consent withdrawal removes the athlete everywhere: aggregates, edges, search entries and the tracking file", async () => {
    const p3 = must(w.p[3], "P3");
    // Before: P3 is in the aggregates and the search entries, t2 has windows, the file holds t2.
    await recomputeFromSample(w.tenantId, matchId);
    await inW((em) => refreshMatchAggregates(em, matchId));
    await storeRecord();
    const before = await inW(async (em) => ({
      agg: await em.count(VideoPlayerAggregateRow, { athleteId: p3 }),
      entries: await em.count(VideoSearchEntryRow, { athleteId: p3 }),
      windows: await em.count(VideoWindowMetricRow, { matchId, trackId: "t2" }),
    }));
    expect(before.agg).toBeGreaterThan(0);
    expect(before.entries).toBeGreaterThan(0);
    expect(before.windows).toBeGreaterThan(0);

    // The guardian withdraws at the source (safety answers who is consented); the event is then
    // handled here directly, so the erasure is done before the reads below.
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: p3, kind: "video_analysis", granted: false },
      { authData: w.g3 },
    );
    await onConsentChanged({
      version: 1,
      dedupeKey: "test-consent-data-platform",
      tenantId: w.tenantId,
      athleteId: p3,
      kind: "video_analysis",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    const after = await inW(async (em) => ({
      agg: await em.count(VideoPlayerAggregateRow, { athleteId: p3 }),
      windowAgg: await em.count(VideoPlayerWindowAggregateRow, { athleteId: p3 }),
      season: await em.count(VideoSeasonAggregateRow, { athleteId: p3 }),
      entries: await em.count(VideoSearchEntryRow, { athleteId: p3 }),
      trackEntries: await em.count(VideoSearchEntryRow, { matchId, trackId: "t2" }),
      windows: await em.count(VideoWindowMetricRow, { matchId, trackId: "t2" }),
      passes: await em.count(VideoPassEdgeRow, {
        matchId,
        $or: [{ fromTrackId: "t2" }, { toTrackId: "t2" }],
      }),
      together: await em.count(VideoTogetherEdgeRow, {
        matchId,
        $or: [{ aTrackId: "t2" }, { bTrackId: "t2" }],
      }),
      network: await em.count(VideoNetworkMetricRow, { matchId, trackId: "t2" }),
      teamPlayers: (await em.find(VideoTeamAggregateRow, { matchId })).map((r) => r.players),
      store: await em.findOneOrFail(VideoTrackingStoreRow, { matchId }),
      link: await em.findOneOrFail(VideoTrackIdentityRow, { matchId, trackId: "t2" }),
    }));
    expect(after).toMatchObject({
      agg: 0,
      windowAgg: 0,
      season: 0,
      entries: 0,
      trackEntries: 0,
      windows: 0,
      passes: 0,
      together: 0,
      network: 0,
    });
    expect(after.teamPlayers.every((n) => n === 0)).toBe(true);
    expect(after.link.athleteId ?? null).toBeNull();
    // The file held t2: it was marked for a rewrite without it, and with no Doha CPU job here the
    // whole file was deleted (fail closed). Either way no copy with t2 is left.
    expect(after.store).toMatchObject({ state: "deleted", fileId: null });
    // Search no longer names them, and their moments no longer carry them.
    const r = await video_analysis.searchVideoMoments({ teamId: w.u10.id, q: "sprint" }, as());
    expect(r.results.every((x) => x.athleteId === null)).toBe(true);
    expect(
      await code(
        video_analysis.searchVideoMoments({ teamId: w.u10.id, q: "sprint", athleteId: p3 }, as()),
      ),
    ).toBe("not_found");
  });
});

describe("a withdrawal while the flag is off", () => {
  it("writes nothing new: the affected match's team and season sums are deleted, not rebuilt", async () => {
    await inW((em) => refreshMatchAggregates(em, matchId));
    const entriesBefore = await inW((em) => em.count(VideoSearchEntryRow, { matchId }));
    await setTenantFlag(w.tenantId, FLAG, false);
    try {
      await eraseAthleteFromPlatform(w.tenantId, [matchId]);
    } finally {
      await setTenantFlag(w.tenantId, FLAG, true);
    }
    const after = await inW(async (em) => ({
      team: await em.count(VideoTeamAggregateRow, { matchId }),
      players: await em.count(VideoPlayerAggregateRow, { matchId }),
      season: await em.count(VideoSeasonAggregateRow, { teamId: w.u10.id }),
      entries: await em.count(VideoSearchEntryRow, { matchId }),
    }));
    expect(after).toMatchObject({ team: 0, players: 0, season: 0 });
    expect(after.entries).toBeLessThanOrEqual(entriesBefore);
  });
});

describe("tenant isolation (RLS ENABLE + FORCE on every new table)", () => {
  it("another academy reads none of these rows and its coach reaches none of these endpoints", async () => {
    await storeRecord();
    // Every new table (the season rows by the match's team, the rest by the match).
    const tables = [
      "video_tracking_stores",
      "video_window_metrics",
      "video_pass_edges",
      "video_together_edges",
      "video_network_metrics",
      "video_agg_player_match",
      "video_agg_player_window",
      "video_agg_team_match",
      "video_search_entries",
    ];
    const count = async (em: Em) => {
      let n = 0;
      for (const t of tables) {
        const r = await em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM ${t} WHERE match_id = ?`,
          [fromPublicId("videoMatch", matchId)],
        );
        n += Number(must(r[0], "count").n);
      }
      const seasons = await em.execute<{ n: string }[]>(
        "SELECT count(*)::text AS n FROM video_agg_season WHERE team_id = ?",
        [fromPublicId("team", w.u10.id)],
      );
      return n + Number(must(seasons[0], "count").n);
    };
    await inW((em) => refreshMatchAggregates(em, matchId));
    expect(await inW(count)).toBeGreaterThan(0);
    expect(await inW2(count)).toBe(0);
    // An unwrapped read (no tenant set) sees nothing either: RLS fails closed.
    const unwrapped = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM video_tracking_stores");
    expect(Number(must(unwrapped[0], "count").n)).toBe(0);
    await setTenantFlag(w2.tenantId, FLAG, true);
    const who = { authData: w2.coach };
    for (const call of [
      video_analysis.videoMatchAnalytics({ id: matchId }, who),
      video_analysis.recomputeVideoMatch({ idempotencyKey: idem(), id: matchId }, who),
      video_analysis.videoTeamAnalytics({ teamId: w.u10.id }, who),
      video_analysis.searchVideoMoments({ teamId: w.u10.id, q: "pass" }, who),
      video_analysis.videoAthleteAnalytics(
        { athleteId: must(w.p[3], "P3"), teamId: w.u10.id },
        who,
      ),
    ])
      expect(await code(call)).toBe("not_found");
    // A guardian of this academy is no coach: not_found too.
    expect(
      await code(video_analysis.videoMatchAnalytics({ id: matchId }, { authData: w.g4 })),
    ).toBe("not_found");
  });

  it("a row written for one academy under another's tenant is refused by the policy", async () => {
    const m = await inW((em) => em.findOneOrFail(VideoMatchRow, { id: matchId }));
    const err = await code(
      withTenant(await getOrm(), { tenantID: w2.tenantId }, async (em) => {
        em.create(VideoWindowMetricRow, {
          id: newPublicId("videoWindowMetric"),
          tenantId: w.tenantId,
          matchId: m.id,
          jobId: null,
          trackId: "t2",
          startMs: 0,
          metric: "distance_m",
          value: 1,
          confidence: 0.9,
          source: "sample",
        });
        await em.flush();
      }),
    );
    expect(err).not.toBe("ok");
  });
});
