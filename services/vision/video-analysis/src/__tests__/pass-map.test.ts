import { withTenant } from "@academorix/db";
import { buildPassMap, PASS_MIN_CONFIDENCE, VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safety, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { code } from "../../../../care/safety/src/__tests__/test-world";
import { idem } from "../../../../platform/service-kit/testing";
import { coachedFixture } from "../modules/match_analysis/services/access.service";
import { VideoEventRow, VideoTrackIdentityRow } from "../database/entities/entities";
import { onConsentChanged } from "../modules/match_analysis/actions/internal.action";
import { getOrm } from "../database/orm";
import { startWorkflow } from "../modules/match_analysis/services/pipeline.service";
import { LocalFakeRunner } from "../modules/match_analysis/services/runner.service";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * The pass map, pass patterns and quadrant chart (ACA-1430, `video.passMap`), Encore test:
 * - off (the default): the endpoint is not_found for the coach, whatever `video.analysis` says;
 * - on: the team's coach reads a map made of the stored pass events (the fake result's, as ingest
 *   keeps them: an opponent's pass has no track); nobody carries a number or a name until a coach
 *   confirms the track, and then only while the athlete's video consent stands (re-read per call);
 * - the review timeline's edits show at once (an event removed or added moves the counts);
 * - a range narrows the map, a bad one is refused; a match not yet analysed is not ready;
 * - only the team's coach: another team's coach, guardians and another academy get not_found;
 * - approval ends the exclusion of unlinked tracks: their passes become unattributed counts.
 */

let w: VideoWorld;
let other: VideoWorld;
let matchId = "";
/** P3's track (shirt 4 in the fake result), confirmed by the coach below. */
let p3Track = "";
const as = () => ({ authData: w.coach });
/** P3's athlete id (jersey 4: consented by their guardian G3 in the video world). */
const p3 = () => {
  const id = w.p[3];
  if (!id) throw new Error("the video world has a P3");
  return id;
};
/** Our side's tracks in the fake result, as ingest lists them. */
const HOME = VIDEO_FAKE_RESULT_V1.tracks.filter((t) => t.teamSide === "home").map((t) => t.trackId);
const coach = () => ({ ...w.coach, tenantID: w.tenantId });
const map = (query: { fromMs?: number; toMs?: number } = {}, who: AuthData = w.coach) =>
  video_analysis.videoPassMap({ id: matchId, ...query }, { authData: who });
const passEvents = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(VideoEventRow, { matchId, kind: "pass", removedAt: null }),
  );

beforeAll(async () => {
  w = await videoWorld("vpm");
  other = await videoWorld("vpo");
  for (const x of [w, other]) await setTenantFlag(x.tenantId, "video.analysis", true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  matchId = m.id;
  await startWorkflow(
    coach(),
    matchId,
    await coachedFixture(coach(), w.fixtureId),
    new LocalFakeRunner(),
  );
});
afterAll(async () => {
  for (const x of [w, other])
    for (const k of ["video.analysis", "video.passMap"]) await setTenantFlag(x.tenantId, k, null);
});

describe("video.passMap", () => {
  it("off (the default): not_found, for the coach too", async () => {
    expect(await code(map())).toBe("not_found");
  });

  it("on: a map of the stored pass events; nobody is named before a coach confirms a track", async () => {
    await setTenantFlag(w.tenantId, "video.passMap", true);
    const got = await map();
    const events = await passEvents();
    expect(events.length).toBeGreaterThan(0);
    expect(got.matchId).toBe(matchId);
    expect(got.sample).toBe(true);
    expect(got.pitch).toEqual(VIDEO_FAKE_RESULT_V1.pitch);
    expect(got.totals.events).toBe(events.length);
    // An opponent's pass keeps no track at ingest: it is counted, never drawn.
    expect(got.totals.unattributed).toBe(events.filter((e) => e.trackId === null).length);
    expect(got.totals.counted + got.totals.unattributed + got.totals.lowConfidence).toBe(
      events.length,
    );
    expect(got.passes.length).toBeGreaterThan(0);
    // Our side's tracks only, and every one is anonymous: the worker read shirt numbers, but no
    // coach has confirmed anyone.
    for (const p of got.players) {
      expect(HOME).toContain(p.trackId);
      expect([p.number, p.label]).toEqual([null, ""]);
    }
    for (const p of got.quadrant.points) expect([p.number, p.label]).toEqual([null, ""]);
    expect(JSON.stringify(got)).not.toMatch(/athlete|ath_|P3|P4/);
    // The service adds nothing of its own to the domain's answer.
    const again = buildPassMap({
      pitch: got.pitch,
      events: events.map((e) => ({
        tMs: e.tMs,
        trackId: e.trackId ?? null,
        xM: e.xM ?? null,
        yM: e.yM ?? null,
        confidence: e.confidence,
      })),
      players: HOME.map((trackId) => ({ trackId, number: null, label: "" })),
    });
    expect(got.totals).toEqual(again.totals);
    expect(got.patterns).toEqual(again.patterns);
    expect(got.totals.lowConfidence).toBe(
      events.filter((e) => e.trackId !== null && e.confidence < PASS_MIN_CONFIDENCE).length,
    );
  });

  it("a coach's confirmation names that player: the shirt number and a short label, no athlete id", async () => {
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    const t = ids.identities.find((x) => x.suggestedAthleteId === p3());
    if (!t) throw new Error("a track suggested for P3 (jersey 4)");
    // A suggestion alone names nobody.
    expect((await map()).players.find((p) => p.trackId === t.trackId)).toMatchObject({
      number: null,
      label: "",
    });
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: t.trackId, athleteId: p3() },
      as(),
    );
    p3Track = t.trackId;
    const got = await map();
    const named = got.players.filter((p) => p.number !== null || p.label !== "");
    expect(named).toHaveLength(1);
    expect(named[0]).toMatchObject({ trackId: p3Track, number: 4 });
    expect(named[0]?.label).toMatch(/^P3/);
    expect(JSON.stringify(got)).not.toMatch(/athlete|ath_/);
  });

  it("a withdrawn video consent takes the name off at once, before the subscriber runs", async () => {
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: p3(), kind: "video_analysis", granted: false },
      { authData: w.g3 },
    );
    const got = await map();
    expect(got.players.every((p) => p.number === null && p.label === "")).toBe(true);
  });

  it("the review timeline's edits show: a removed pass lowers the counts, an added one raises them", async () => {
    const before = await map();
    const timeline = await video_analysis.videoEvents({ id: matchId }, as());
    const pass = timeline.events.find((e) => e.kind === "pass" && e.trackId !== null);
    if (!pass) throw new Error("the fake result has a pass of ours");
    await video_analysis.removeVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: pass.id },
      as(),
    );
    const fewer = await map();
    expect(fewer.totals.events).toBe(before.totals.events - 1);
    await video_analysis.restoreVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: pass.id },
      as(),
    );
    const added = await video_analysis.addVideoEvent(
      {
        idempotencyKey: idem(),
        id: matchId,
        kind: "pass",
        tMs: 599_000,
        trackId: pass.trackId,
        xM: 30,
        yM: 20,
      },
      as(),
    );
    expect(added.confidence).toBe(1);
    const more = await map();
    expect(more.totals.events).toBe(before.totals.events + 1);
  });

  it("a range narrows the map; a range outside the video or turned round is refused", async () => {
    const all = await map();
    const half = await map({ toMs: 300_000 });
    expect(half.range).toEqual({ fromMs: null, toMs: 300_000 });
    expect(half.totals.events).toBeLessThan(all.totals.events);
    expect(half.passes.every((p) => p.tMs <= 300_000)).toBe(true);
    const spell = await map({ fromMs: 100_000, toMs: 200_000 });
    expect(spell.passes.every((p) => p.tMs >= 100_000 && p.tMs <= 200_000)).toBe(true);
    expect(await code(map({ toMs: 601_000 }))).toBe("invalid_argument");
    expect(await code(map({ fromMs: 200_000, toMs: 100_000 }))).toBe("invalid_argument");
  });

  it("a match not yet analysed has no map to read", async () => {
    const fresh = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    expect(await code(video_analysis.videoPassMap({ id: fresh.id }, as()))).toBe(
      "failed_precondition",
    );
  });

  it("only the team's coach: another team's coach, guardians, the adult athlete and another academy get not_found", async () => {
    for (const who of [w.otherCoach, w.g3, w.guardian, w.adult])
      expect(await code(map({}, who))).toBe("not_found");
    // Another academy, with the flags on, still cannot name this academy's match.
    await setTenantFlag(other.tenantId, "video.passMap", true);
    expect(await code(map({}, other.coach))).toBe("not_found");
    expect(await code(map({}, other.owner))).toBe("not_found");
  });

  it("after approval, tracks no coach linked are excluded: their passes are counted, not drawn", async () => {
    // P3 was unlinked by the withdrawal above, so no track of ours is linked: the subscriber's
    // work, run here as a redelivery would.
    await onConsentChanged({
      version: 1,
      dedupeKey: "test-consent-pass-map",
      tenantId: w.tenantId,
      athleteId: p3(),
      kind: "video_analysis",
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    const tracks = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(VideoTrackIdentityRow, { matchId }),
    );
    expect(tracks.every((t) => t.athleteId === null)).toBe(true);
    const got = await map();
    const events = await passEvents();
    expect(events.every((e) => e.trackId === null)).toBe(true);
    expect(got.totals).toMatchObject({ counted: 0, linked: 0, unattributed: events.length });
    expect(got.passes).toEqual([]);
    expect(got.players).toEqual([]);
    expect(got.quadrant).toMatchObject({ ready: false, points: [] });
  });
});
