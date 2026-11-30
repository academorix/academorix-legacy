import { withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safety, scheduling, studio, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { coachedFixture } from "../services/access.service";
import { VideoTrackIdentityRow, VideoTrackPathRow } from "../../../database/entities/entities";
import { onConsentChanged } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { jobSpecFor, startWorkflow, VIDEO_MOMENT_STEP_MS } from "../services/pipeline.service";
import { LocalFakeRunner, type VideoJobRunner } from "../services/runner.service";
import { SAMPLE_MOMENT_REFUSED } from "../../sample/functions/sample-result.function";
import {
  asRealEngineResult,
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../__tests__/test-world";

/*
 * "Open this moment in Coach Studio" (AI scope wave 2, `video.studioMoment`), Encore test:
 * - off (the default): the worker is not asked for positions, a result's paths are dropped at
 *   ingest, and both moment endpoints answer not_found;
 * - on: the paths are stored; the team's coach sees everyone at a moment and opens it as a new
 *   Coach Studio board through Studio's own endpoint (as the coach); the preview names only a
 *   coach-confirmed, consented athlete, the board names nobody (shirt numbers only, so a later
 *   withdrawal has nothing to chase); nobody else (another team's coach, a guardian) gets in;
 * - a sample (the demo engine's result): the preview is labelled, the open is refused with the
 *   reason (a board would keep demo positions with no label);
 * - a withdrawal deletes the child's position path.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: VideoWorld;
let matchId = "";
/** P3's track, confirmed by the coach below. */
let p3Track = "";
const as = () => ({ authData: w.coach });
const coach = () => ({ ...w.coach, tenantID: w.tenantId }) as AuthData & { tenantID: string };
const rfdetrStub: VideoJobRunner = {
  name: "rfdetr",
  needsLocalVideo: false,
  run: () => Promise.resolve({ kind: "done", result: null }),
};
const stored = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.count(VideoTrackPathRow, { matchId: matchId as never }),
  );
const rerun = async () =>
  startWorkflow(
    coach(),
    matchId,
    await coachedFixture(coach(), w.fixtureId),
    new LocalFakeRunner(),
  );
const moment = (tMs: number, who: AuthData = w.coach) =>
  video_analysis.matchMoment({ id: matchId, tMs }, { authData: who });
const open = (who: AuthData = w.coach, key = idem()) =>
  video_analysis.openMomentInStudio(
    { idempotencyKey: key, id: matchId, tMs: 125_000, title: "Match moment 02:05" },
    { authData: who },
  );

beforeAll(async () => {
  w = await videoWorld("vmo");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  // Coach Studio reads teams and squads from scheduling: the same U10 Boys there.
  await scheduling.syncTeam(
    { teamId: w.u10.id, name: "U10 Boys", sportKey: "football" },
    { authData: w.owner },
  );
  await scheduling.syncRoster(
    {
      teamId: w.u10.id,
      members: w.p.map((athleteId, i) => ({
        athleteId,
        firstName: `P${i}`,
        lastName: "U10Boys",
        jerseyNumber: i + 1,
      })),
    },
    { authData: w.owner },
  );
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  matchId = m.id;
  await rerun();
});
afterAll(async () => {
  for (const k of ["video.analysis", "video.studioMoment"])
    await setTenantFlag(w.tenantId, k, null);
});

describe("video.studioMoment", () => {
  it("off (the default): no positions asked for or stored, the endpoints are not_found", async () => {
    expect(VIDEO_FAKE_RESULT_V1.paths?.length).toBeGreaterThan(0);
    expect(await stored()).toBe(0);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      await coachedFixture(coach(), w.fixtureId),
      rfdetrStub,
    );
    expect(spec.paths).toBeNull();
    expect(await code(moment(125_000))).toBe("not_found");
    expect(await code(open())).toBe("not_found");
  });

  it("on: the worker is asked for one position a second and the paths are stored", async () => {
    await setTenantFlag(w.tenantId, "video.studioMoment", true);
    const spec = await jobSpecFor(
      coach(),
      "vjb_x",
      { objectKey: "k", durationS: 600, sportKey: "football", teamSide: "home" },
      await coachedFixture(coach(), w.fixtureId),
      rfdetrStub,
    );
    expect(spec.paths).toEqual({ stepMs: VIDEO_MOMENT_STEP_MS });
    await rerun();
    // Our side's tracks and the ball only (finding #27): an opponent or a referee keeps no path.
    const ours = VIDEO_FAKE_RESULT_V1.tracks.filter(
      (t) => t.teamSide === "home" && t.role !== "referee",
    ).length;
    expect(ours).toBeLessThan(VIDEO_FAKE_RESULT_V1.tracks.length);
    expect(await stored()).toBe(ours + 1);
  });

  it("a moment: our players and the ball (no opponent is kept); a name only once confirmed", async () => {
    const before = await moment(125_000);
    expect(before.placements.some((p) => p.kind === "player")).toBe(true);
    expect(before.placements.some((p) => p.kind === "opponent")).toBe(false);
    expect(before.placements.filter((p) => p.kind === "ball")).toHaveLength(1);
    expect(before.placements.every((p) => p.athleteId === null && p.label === "")).toBe(true);
    expect(before.surfaceId).toBe("football-7");
    expect(before.keyMoments.every((k) => k.kind === "shot")).toBe(true);

    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    const t = ids.identities.find((x) => x.suggestedAthleteId === w.p[3]);
    expect(t, "a track suggested for P3 (jersey 4)").toBeDefined();
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: t!.trackId, athleteId: w.p[3]! },
      as(),
    );
    p3Track = t!.trackId;
    const after = await moment(125_000);
    const named = after.placements.filter((p) => p.athleteId);
    expect(named).toEqual([expect.objectContaining({ trackId: t!.trackId, athleteId: w.p[3] })]);
    expect(named[0]!.label).toMatch(/^P3/);
    // A suggestion the coach never confirmed carries no name.
    const suggested = ids.identities.filter((x) => x.suggestedAthleteId && !x.confirmed);
    for (const s of suggested.filter((x) => x.trackId !== t!.trackId))
      expect(after.placements.find((p) => p.trackId === s.trackId)?.athleteId ?? null).toBeNull();
    expect(await code(moment(601_000))).toBe("invalid_argument");
  });

  it("a sample result's moment is shown labelled but never opened as a board", async () => {
    expect((await moment(125_000)).sample).toBe(true);
    expect((await moment(125_000)).processedIn).toBeNull();
    const boards = async () => (await studio.studioBoards({}, as())).boards.length;
    const before = await boards();
    await expect(open()).rejects.toMatchObject({
      code: "failed_precondition",
      message: SAMPLE_MOMENT_REFUSED,
    });
    expect(await boards()).toBe(before);
  });

  it("opens the moment as a new Coach Studio board for the team, through Studio as the coach", async () => {
    // From here on the result stands for a real engine's (the suite can only run the demo one).
    await asRealEngineResult(w.tenantId, matchId);
    expect((await moment(125_000)).sample).toBe(false);
    const key = idem();
    const made = await open(w.coach, key);
    expect(made.boardId).toMatch(/^brd_/);
    const board = await studio.studioBoard({ id: made.boardId }, as());
    expect(board.teamId).toBe(w.u10.id);
    expect(board.title).toBe("Match moment 02:05");
    expect(board.content.tokens).toHaveLength(made.placed);
    // A board is a copy that a later consent withdrawal can't reach: no athlete id and no name on
    // any token, even P3's (confirmed, consented); P3 is their shirt number, as on the pitch.
    expect(board.content.tokens.filter((x) => x.athleteId)).toEqual([]);
    expect(board.content.tokens.every((x) => x.label === "")).toBe(true);
    expect(JSON.stringify(board.content)).not.toContain("P3");
    expect(board.content.tokens.find((x) => x.id === `vm_${p3Track}`)?.number).toBe(4);
    expect(board.content.tokens.some((x) => x.kind === "ball")).toBe(true);
    // The same intent again: the same board, not a second one.
    expect((await open(w.coach, key)).boardId).toBe(made.boardId);
  });

  it("only the team's coach: another team's coach and a guardian get not_found", async () => {
    for (const who of [w.otherCoach, w.g3, w.guardian]) {
      expect(await code(moment(125_000, who))).toBe("not_found");
      expect(await code(open(who))).toBe("not_found");
    }
  });

  it("a withdrawn video consent takes the name off at once", async () => {
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "video_analysis", granted: false },
      { authData: w.g3 },
    );
    const now = await moment(125_000);
    expect(now.placements.every((p) => p.athleteId === null)).toBe(true);
  });

  it("the withdrawal deletes the child's position path: they are no longer on a moment", async () => {
    expect(p3Track).toMatch(/^t\d+$/);
    const paths = async (mine: boolean) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.count(VideoTrackPathRow, {
          matchId: matchId as never,
          trackId: mine ? p3Track : { $ne: p3Track },
        }),
      );
    const others = await paths(false);
    // (The subscriber may already have run for the previous test's withdrawal; a redelivery is
    // harmless.)
    await onConsentChanged({
      version: 1,
      dedupeKey: "test-consent",
      tenantId: w.tenantId,
      athleteId: w.p[3]!,
      kind: "video_analysis",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    expect(await paths(true)).toBe(0);
    expect(await paths(false)).toBe(others);
    const t = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(VideoTrackIdentityRow, { matchId: matchId as never, trackId: p3Track }),
    );
    expect([t.athleteId, t.suggestedAthleteId, t.shirtNumber]).toEqual([null, null, null]);
    const now = await moment(125_000);
    expect(now.placements.find((p) => p.trackId === p3Track)).toBeUndefined();
  });

  it("after review, only consented, linked tracks keep a path; the ball's stays", async () => {
    // P3 was unlinked by the withdrawal above: no track of ours is linked any more.
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    const left = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoTrackPathRow, { matchId: matchId as never }),
    );
    expect(left.map((p) => p.trackId)).toEqual(["ball"]);
  });
});
