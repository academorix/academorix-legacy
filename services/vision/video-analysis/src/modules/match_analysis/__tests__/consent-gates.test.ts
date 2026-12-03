// Academorix file contract:
// Purpose: proves the consent gates of video analysis: no consent, no suggestion, link or reading; a child needs both video consents; a withdrawal removes the link and everything derived from it.
// Boundary: encore test world of video-analysis with the local fake runner; no provider is called; the consents are the safety service's, set by the guardians in the world.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { safety, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { giveFamilyConsent } from "../../../../../../care/safety/src/__tests__/test-world";
import { MetricReadingRow } from "../../../../../../academorix/development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../academorix/development/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  VideoEventRow,
  VideoPlayerMetricRow,
  VideoTrackHeatmapRow,
  VideoTrackIdentityRow,
  VideoTrackPathRow,
} from "../../../database/entities/entities";
import { onConsentChanged } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * Consent decides who exists (AGENTS.md; DPIA sections 6 and 12). In the test world P0 (shirt 1,
 * track t1) has no video consent, P3 (shirt 4, track t2) has both (`video` and `video_analysis`,
 * given by the guardian). Proven here:
 *  - without consent: never suggested, never linked, never given a number or a reading, the
 *    guardian sees nothing;
 *  - a child needs BOTH consents (`video` and `video_analysis`): one is not enough;
 *  - a withdrawal removes the link, the shirt number, the metrics, heat map and position path of
 *    the athlete's track, detaches its events, and has development forget the readings.
 */

let w: VideoWorld;
let matchId = "";
const as = () => ({ authData: w.coach });
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};
const link = (trackId: string, athleteId: string | null) =>
  video_analysis.setTrackIdentity(
    { idempotencyKey: idem(), id: matchId, trackId, athleteId },
    as(),
  );
const rows = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    identities: await em.find(VideoTrackIdentityRow, { matchId: matchId as never }),
    metrics: await em.find(VideoPlayerMetricRow, { matchId: matchId as never }),
    heatmaps: await em.find(VideoTrackHeatmapRow, { matchId: matchId as never }),
    paths: await em.find(VideoTrackPathRow, { matchId: matchId as never }),
    events: await em.find(VideoEventRow, { matchId: matchId as never }),
  }));
const readings = async (athleteId: string) =>
  withTenant(await devOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(MetricReadingRow, { athleteId: athleteId as never, source: "video" }),
  );
const withdraw = (athleteId: string, kind: "video" | "video_analysis") =>
  onConsentChanged({
    version: 1,
    dedupeKey: `gate-${athleteId}-${kind}`,
    tenantId: w.tenantId,
    athleteId,
    kind,
    granted: false,
    occurredAt: new Date().toISOString(),
  });

/**
 * Run `act` with safety's `consent-changed` held back (published to no subscriber) and return the
 * last answer it announced. The live `video-analysis-consent` subscription otherwise races the
 * test's own hand-over of the same withdrawal for the same rows, and whichever runs second
 * unlinks nothing (it won on the 22d stack, ACA-2630). Holding it, the test hands the very
 * message safety published to the handler, so the count is exactly the unlink it caused.
 */
async function heldAnnouncement(act: () => Promise<unknown>): Promise<ConsentChangedV1> {
  const spy = vi.spyOn(consentChanged, "publish").mockResolvedValue("held");
  try {
    await act();
    const last = spy.mock.calls.at(-1)?.[0];
    if (!last) throw new Error("safety announced no consent change");
    return last;
  } finally {
    spy.mockRestore();
  }
}

beforeAll(async () => {
  w = await videoWorld("vcg");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  await setTenantFlag(w.tenantId, "video.analysis.playerStats", true);
  await setTenantFlag(w.tenantId, "video.studioMoment", true);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    as(),
  );
  matchId = m.id;
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: matchId, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts)
    await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
  await video_analysis.matchUploaded({ idempotencyKey: idem(), id: matchId }, as());
});
afterAll(async () => {
  for (const k of ["video.analysis", "video.analysis.playerStats", "video.studioMoment"])
    await setTenantFlag(w.tenantId, k, null);
});

describe("without consent", () => {
  it("is never suggested, linked, measured or read for the athlete", async () => {
    const ids = await video_analysis.matchIdentities({ id: matchId }, as());
    expect(ids.roster.find((r) => r.athleteId === w.p[0])!.consented).toBe(false);
    const t1 = ids.identities.find((x) => x.trackId === "t1")!; // shirt 1 = P0
    expect(t1.suggestedAthleteId).toBeNull();
    expect(t1.athleteId).toBeNull();
    expect(await code(link("t1", w.p[0]!))).toBe("failed_precondition");
    const r = await rows();
    expect(
      r.identities.some((x) => x.athleteId === w.p[0] || x.suggestedAthleteId === w.p[0]),
    ).toBe(false);
    expect(r.metrics.every((x) => x.athleteId !== w.p[0])).toBe(true);
    // Approval: nothing reaches development or the guardian for P0.
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    expect(await readings(w.p[0]!)).toHaveLength(0);
    expect(
      (await video_analysis.videoSummary({ fixtureId: w.fixtureId }, { authData: w.guardian }))
        .matches,
    ).toEqual([]);
  });
});

describe("a child needs both consents", () => {
  it("one of the two is not enough; both are", async () => {
    // A second match (the first is approved and closed to edits).
    const m = await video_analysis.createVideoMatch(
      { idempotencyKey: idem(), fixtureId: w.fixture2Id },
      as(),
    );
    const up = await video_analysis.requestMatchUpload(
      { idempotencyKey: idem(), id: m.id, name: "u10b.mp4", mime: "video/mp4", sizeBytes: 2048 },
      as(),
    );
    for (const p of up.parts)
      await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
    await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
    matchId = m.id;
    const guardian = { authData: w.guardian };
    await giveFamilyConsent(w.guardian); // P0's family uses the app (first-use consent)
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[0]!, kind: "video_analysis", granted: true },
      guardian,
    );
    expect(await code(link("t1", w.p[0]!))).toBe("failed_precondition");
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[0]!, kind: "video", granted: true },
      guardian,
    );
    expect((await link("t1", w.p[0]!)).athleteId).toBe(w.p[0]);
    // Taking one back is enough to unlink again: safety announces the withdrawal, and that very
    // message unlinks the track.
    const announced = await heldAnnouncement(() =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: w.p[0]!, kind: "video", granted: false },
        guardian,
      ),
    );
    expect(announced).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      athleteId: w.p[0],
      kind: "video",
      granted: false,
    });
    expect((await onConsentChanged(announced)).unlinked).toBe(1);
    // A redelivery of it finds nothing more.
    expect((await onConsentChanged(announced)).unlinked).toBe(0);
    expect((await rows()).identities.find((x) => x.trackId === "t1")!.athleteId).toBeNull();
  });
});

describe("a withdrawal removes the link and everything derived", () => {
  it("shirt number, metrics, heat map, path, event ties and development's readings", async () => {
    const t2 = (await link("t2", w.p[3]!)).athleteId;
    expect(t2).toBe(w.p[3]);
    const before = await rows();
    expect(before.metrics.some((x) => x.trackId === "t2" && x.athleteId === w.p[3])).toBe(true);
    expect(before.identities.find((x) => x.trackId === "t2")!.shirtNumber).not.toBeNull();

    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "video_analysis", granted: false },
      { authData: w.g3 },
    );
    expect((await withdraw(w.p[3]!, "video_analysis")).unlinked).toBe(1);

    const after = await rows();
    const t = after.identities.find((x) => x.trackId === "t2")!;
    expect([t.athleteId, t.suggestedAthleteId, t.shirtNumber, t.confirmedAt]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(after.metrics.filter((x) => x.trackId === "t2")).toHaveLength(0);
    expect(after.heatmaps.filter((x) => x.trackId === "t2")).toHaveLength(0);
    expect(after.paths.filter((x) => x.trackId === "t2")).toHaveLength(0);
    expect(after.events.filter((e) => e.trackId === "t2")).toHaveLength(0);
    // The events stay (team level), only their tie to the athlete's track is gone.
    expect(after.events.length).toBe(before.events.length);
    // Other players' numbers are untouched.
    expect(after.metrics.some((x) => x.trackId !== "t2")).toBe(true);
    expect(await readings(w.p[3]!)).toHaveLength(0);
    // A redelivery finds nothing more.
    expect((await withdraw(w.p[3]!, "video_analysis")).unlinked).toBe(0);
  });
});
