// Academorix file contract:
// Purpose: proves the review timeline: a coach lists, adds, corrects and removes events only while the match is in review, only on our side's tracks, and every edit is marked as coach-made.
// Boundary: encore test world of video-analysis with the local fake runner; no provider is called; events never carry an athlete id.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import { VIDEO_FAKE_RESULT_V1 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { competition, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import { VideoEventRow, VideoTrackIdentityRow } from "../../../database/entities/entities";
import { MAX_EVENTS } from "../actions/events-api.action";
import { runRetention } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * Review timeline (lead's queue, step 2). The run's events are a draft: in `review` the coach can
 * add one the run missed, correct one (kind, time, track, position) and remove one that was not
 * real. Refused: anyone but the fixture's coach (not_found), a match that is not in review, an
 * unknown kind, a time after the end, a position off the pitch, a track of the other side or a
 * referee, an empty correction. An edited event has confidence 1 and says who made it.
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
const list = () => video_analysis.videoEvents({ id: matchId }, as());
const add = (over: Record<string, unknown> = {}, who = as()) =>
  video_analysis.addVideoEvent(
    {
      idempotencyKey: idem(),
      id: matchId,
      kind: "pass",
      tMs: 1000,
      trackId: null,
      xM: 10,
      yM: 10,
      ...over,
    } as never,
    who,
  );

beforeAll(async () => {
  w = await videoWorld("vev");
  await setTenantFlag(w.tenantId, "video.analysis", true);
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
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("reading the timeline", () => {
  it("lists the run's events in time order with our side's tracks, editable in review", async () => {
    const t = await list();
    expect(t.editable).toBe(true);
    expect((await video_analysis.videoMatch({ id: matchId }, as())).status).toBe("review");
    expect(t.events).toHaveLength(VIDEO_FAKE_RESULT_V1.events.length);
    const times = t.events.map((e) => e.tMs);
    expect(times).toEqual(times.slice().sort((a, b) => a - b));
    expect(t.events.every((e) => e.source === "detected" && e.editedAt === null)).toBe(true);
    expect(t.pitch).not.toBeNull();
    // Only our side's tracks (no referee, nothing from the other side), never an athlete.
    expect(t.tracks.length).toBeGreaterThan(0);
    expect(JSON.stringify(t)).not.toMatch(/athlete/i);
  });

  it("only the coach of the fixture's team reads it", async () => {
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(await code(video_analysis.videoEvents({ id: matchId }, { authData: who }))).toBe(
        "not_found",
      );
  });
});

describe("adding an event", () => {
  it("adds one the run missed, marked as the coach's, with confidence 1", async () => {
    const before = (await list()).events.length;
    const key = idem();
    const input = {
      idempotencyKey: key,
      id: matchId,
      kind: "shot" as const,
      tMs: 2000,
      trackId: (await list()).tracks[0]!.trackId,
      xM: 20,
      yM: 15,
    };
    const e = await video_analysis.addVideoEvent(input, as());
    expect(e).toMatchObject({ kind: "shot", tMs: 2000, confidence: 1, source: "coach_added" });
    expect(e.editedAt).not.toBeNull();
    // The same request again answers the same event and adds nothing.
    const again = await video_analysis.addVideoEvent(input, as());
    expect(again.id).toBe(e.id);
    expect((await list()).events).toHaveLength(before + 1);
  });

  it("refuses what the data cannot hold", async () => {
    const t = await list();
    expect(await code(add({ kind: "header" }))).toBe("invalid_argument");
    expect(await code(add({ tMs: -1 }))).toBe("invalid_argument");
    expect(await code(add({ tMs: 1.5 }))).toBe("invalid_argument");
    expect(await code(add({ tMs: (t.durationS ?? 0) * 1000 + 1 }))).toBe("invalid_argument");
    expect(await code(add({ xM: -1 }))).toBe("invalid_argument");
    expect(await code(add({ xM: t.pitch!.lengthM + 1 }))).toBe("invalid_argument");
    // A track that is not one of ours (the other side's t8) is refused.
    expect(await code(add({ trackId: "t8" }))).toBe("failed_precondition");
    expect(await code(add({ trackId: "no-such-track" }))).toBe("failed_precondition");
  });

  it("only the coach adds", async () => {
    for (const who of [w.otherCoach, w.guardian, w.g3])
      expect(await code(add({}, { authData: who }))).toBe("not_found");
  });

  it("a family member never holds competitions.results.enter: refused before competition is asked", async () => {
    const asked = vi.spyOn(competition, "fixture");
    try {
      for (const who of [w.guardian, w.g3])
        expect(await code(add({}, { authData: who }))).toBe("not_found");
      expect(asked).not.toHaveBeenCalled();
      // The coach holds it on their own teams, so competition is asked about this fixture's team
      // (a read, so the timeline the later cases count is unchanged).
      expect((await list()).editable).toBe(true);
      expect(asked).toHaveBeenCalled();
    } finally {
      asked.mockRestore();
    }
  });
});

describe("correcting and removing", () => {
  it("a correction changes the fields given, marks the event and sets confidence 1", async () => {
    const first = (await list()).events.find((e) => e.source === "detected")!;
    const fixed = await video_analysis.updateVideoEvent(
      {
        idempotencyKey: idem(),
        id: matchId,
        eventId: first.id,
        kind: "press",
        tMs: first.tMs + 500,
      },
      as(),
    );
    expect(fixed).toMatchObject({
      id: first.id,
      kind: "press",
      tMs: first.tMs + 500,
      confidence: 1,
      source: "coach_corrected",
    });
    expect(fixed.xM).toBe(first.xM);
    // Clearing the track is a team-level event.
    const cleared = await video_analysis.updateVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: first.id, trackId: null },
      as(),
    );
    expect(cleared.trackId).toBeNull();
    // An event the coach added stays "coach_added" when corrected again.
    const mine = (await list()).events.find((e) => e.source === "coach_added")!;
    const m2 = await video_analysis.updateVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: mine.id, tMs: 2500 },
      as(),
    );
    expect(m2.source).toBe("coach_added");
  });

  it("refuses an empty correction, another side's track and an event of another match", async () => {
    const e = (await list()).events[0]!;
    expect(
      await code(
        video_analysis.updateVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        video_analysis.updateVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id, trackId: "t8" },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        video_analysis.updateVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: newPublicId("videoEvent"), tMs: 1 },
          as(),
        ),
      ),
    ).toBe("not_found");
  });

  it("removing hides the event for 30 days and Undo brings it back; a second removal finds nothing", async () => {
    const e = (await list()).events[0]!;
    const before = (await list()).events.length;
    expect(
      (
        await video_analysis.removeVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        )
      ).ok,
    ).toBe(true);
    const after = await list();
    expect(after.events).toHaveLength(before - 1);
    expect(after.events.some((x) => x.id === e.id)).toBe(false);
    expect(after.removed.map((x) => x.id)).toContain(e.id);
    expect(
      await code(
        video_analysis.removeVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        ),
      ),
    ).toBe("not_found");
    // A removed event can't be corrected, but it can come back as it was.
    expect(
      await code(
        video_analysis.updateVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id, tMs: 1 },
          as(),
        ),
      ),
    ).toBe("not_found");
    const back = await video_analysis.restoreVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: e.id },
      as(),
    );
    expect(back).toMatchObject({ id: e.id, kind: e.kind, tMs: e.tMs });
    const restored = await list();
    expect(restored.events).toHaveLength(before);
    expect(restored.removed.some((x) => x.id === e.id)).toBe(false);
    // Nothing removed: nothing to bring back.
    expect(
      await code(
        video_analysis.restoreVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        ),
      ),
    ).toBe("not_found");
  });

  it("an event with no spot counts; a spot needs both numbers; null clears a spot", async () => {
    const noSpot = await add({ xM: null, yM: null });
    expect(noSpot).toMatchObject({ xM: null, yM: null, source: "coach_added" });
    expect(await code(add({ xM: 10, yM: null }))).toBe("invalid_argument");
    const set = await video_analysis.updateVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: noSpot.id, xM: 12, yM: 8 },
      as(),
    );
    expect([set.xM, set.yM]).toEqual([12, 8]);
    const cleared = await video_analysis.updateVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: noSpot.id, xM: null, yM: null },
      as(),
    );
    expect([cleared.xM, cleared.yM]).toEqual([null, null]);
  });

  it("a track shows its player's name only once the coach linked a player with a video consent", async () => {
    const before = (await list()).tracks.find((t) => t.trackId === "t2")!;
    expect(before.name).toBeNull();
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: matchId, trackId: "t2", athleteId: w.p[3]! },
      as(),
    );
    const linked = (await list()).tracks.find((t) => t.trackId === "t2")!;
    expect(linked.name).toContain("P3");
    // A track nobody confirmed stays a shirt number.
    expect((await list()).tracks.filter((t) => t.name !== null)).toHaveLength(1);
  });
});

describe("the 30-day window of a removed event", () => {
  it("older than 30 days it is neither listed nor restorable; younger it is both", async () => {
    const e = (await list()).events[0]!;
    await video_analysis.removeVideoEvent(
      { idempotencyKey: idem(), id: matchId, eventId: e.id },
      as(),
    );
    const age = async (days: number) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.nativeUpdate(
          VideoEventRow,
          { id: e.id as never },
          { removedAt: new Date(Date.now() - days * 86_400_000) },
        ),
      );
    await age(29);
    expect((await list()).removed.map((x) => x.id)).toContain(e.id);
    await age(31);
    expect((await list()).removed.map((x) => x.id)).not.toContain(e.id);
    expect(
      await code(
        video_analysis.restoreVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        ),
      ),
    ).toBe("not_found");
    // Back inside the window it can come back.
    await age(5);
    expect(
      (
        await video_analysis.restoreVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        )
      ).id,
    ).toBe(e.id);
  });

  it("the retention run deletes an event removed more than 30 days ago, and only that one", async () => {
    const [gone, young] = (await list()).events.slice(0, 2);
    expect(young, "the run has at least two events").toBeDefined();
    const rows = async () =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(VideoEventRow, { id: { $in: [gone!.id, young!.id] as never[] } }),
      );
    for (const e of [gone!, young!])
      await video_analysis.removeVideoEvent(
        { idempotencyKey: idem(), id: matchId, eventId: e.id },
        as(),
      );
    const ageTo = async (id: string, days: number) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.nativeUpdate(
          VideoEventRow,
          { id: id as never },
          { removedAt: new Date(Date.now() - days * 86_400_000) },
        ),
      );
    await ageTo(gone!.id, 31);
    await ageTo(young!.id, 5);
    expect(await rows()).toHaveLength(2);
    // The run reports how many removed events it deleted (a count, never which ones).
    expect((await runRetention()).eventsPurged).toBeGreaterThanOrEqual(1);
    // The old removal is gone for good; the young one can still be brought back; live events stay.
    expect((await rows()).map((r) => r.id)).toEqual([young!.id]);
    expect(
      (
        await video_analysis.restoreVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: young!.id },
          as(),
        )
      ).id,
    ).toBe(young!.id);
    expect((await list()).events.length).toBeGreaterThan(0);
  });
});

describe("only in review", () => {
  it("once approved, nothing can be added, corrected or removed", async () => {
    const e = (await list()).events[0]!;
    // An event on a track of our side that nobody linked: approval must not leave it tied to it.
    const unlinked = (await list()).tracks.find((t) => t.name === null)!;
    await add({ trackId: unlinked.trackId, tMs: 1_000 });
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    expect((await list()).editable).toBe(false);
    const after = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
      events: await em.find(VideoEventRow, { matchId: matchId as never }),
      ids: await em.find(VideoTrackIdentityRow, { matchId: matchId as never }),
    }));
    for (const ev of after.events.filter((x) => x.trackId !== null))
      expect(
        after.ids.find((t) => t.trackId === ev.trackId)?.athleteId,
        `event ${ev.id} is tied to a linked track only`,
      ).not.toBeNull();
    expect(await code(add())).toBe("failed_precondition");
    expect(
      await code(
        video_analysis.updateVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id, tMs: 1 },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        video_analysis.removeVideoEvent(
          { idempotencyKey: idem(), id: matchId, eventId: e.id },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the cap per match is documented", () => {
    expect(MAX_EVENTS).toBe(3000);
  });
});
