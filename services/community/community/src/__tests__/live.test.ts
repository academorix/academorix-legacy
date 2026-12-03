import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { idem } from "#lib/testing";
import { LiveRow } from "../database/entities/entities";
import { purgeTenant } from "../modules/data_lifecycle/actions/lifecycle.action";
import { getOrm } from "../database/orm";
import { communityWorld, setFacts, setSetting, type CommunityWorld } from "./test-world";
import { fakeVideo, fakeVideoAllowed } from "../modules/live/services/registry.service";

/*
 * Live sessions against the fake video provider (ADR 0034): who may start, the camera
 * confirmation when athletes lack photo consent, per-member playback tokens, live comments and
 * reactions, ending, the replay window and its purge. No real provider is called.
 */

let W: CommunityWorld;
const as = (authData: CommunityWorld["owner"]) => ({ authData });
const start = (who: CommunityWorld["owner"], scopePath: string, over = {}) =>
  community.startLiveSession(
    { idempotencyKey: idem(), scopePath, title: "U10 v Rivals", ...over },
    as(who),
  );

beforeAll(async () => {
  W = await communityWorld("cmlive");
});

describe("the fake video provider", () => {
  it("runs only in test and development", () => {
    expect(fakeVideoAllowed({ type: "test" })).toBe(true);
    expect(fakeVideoAllowed({ type: "development" })).toBe(true);
    expect(fakeVideoAllowed({ type: "production" })).toBe(false);
    expect(fakeVideoAllowed({ type: "production", cloud: "aws" })).toBe(false);
  });
});

describe("live sessions", () => {
  it("only staff with community.live on the audience go live", async () => {
    expect(await code(start(W.guardian, W.u10.path))).toBe("permission_denied");
    expect(await code(start(W.teen, W.u10.path))).toBe("permission_denied");
    expect(await code(start(W.coach, W.u12.path))).toBe("permission_denied");
    expect(await code(start(W.headCoach, W.rootPath))).toBe("permission_denied");
  });

  it("athletes without photo consent need the camera confirmation, which is recorded", async () => {
    await setFacts(W, W.kid1, { photoConsent: false, firstName: "Kid1" });
    const pre = await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach));
    expect(pre.athletesWithoutConsent).toBe(1);
    await expect(start(W.headCoach, W.u10.path)).rejects.toThrow(/1 athlete taking part/);
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    expect(live.state).toBe("live");
    // The stream key goes to the starter once; it is not on the row.
    expect(live.ingest?.streamKey).toMatch(/^fake_key_/);
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(LiveRow, { id: live.id as never }),
    );
    expect(row).toMatchObject({ withoutConsent: 1, cameraConfirmedBy: W.headCoach.userID });
    expect(JSON.stringify(row)).not.toContain(live.ingest!.streamKey);
    await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });

    // Members of the audience watch with a token that is theirs alone, for at most an hour.
    const watching = await community.liveSession({ liveId: live.id }, as(W.guardian));
    expect(watching.playback?.url).toContain(encodeURIComponent(W.guardian.userID));
    const ttl = new Date(watching.playback!.expiresAt).getTime() - Date.now();
    expect(ttl).toBeLessThanOrEqual(900_000);
    expect(ttl).toBeGreaterThan(0);

    // Live comments and reactions follow the ordinary rules.
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "live", targetId: live.id, body: "Come on U10!" },
      as(W.guardian),
    );
    expect(c.state).toBe("published");
    expect(
      await code(
        community.addComment(
          { idempotencyKey: idem(), targetType: "live", targetId: live.id, body: "Go" },
          as(W.teen),
        ),
      ),
    ).toBe("permission_denied");
    await community.setReaction(
      { idempotencyKey: idem(), targetType: "live", targetId: live.id, emoji: "👏" },
      as(W.teen),
    );
    // A moderator removes a live comment.
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "comment",
        targetId: c.id,
        action: "remove",
        reason: "Off topic",
      },
      as(W.owner),
    );
    const left = await community.communityComments(
      { targetType: "live", targetId: live.id },
      as(W.otherGuardian),
    );
    expect(left.comments).toEqual([]);

    // Only the starter or a moderator ends it; then the replay is there for 7 days.
    expect(
      await code(
        community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.coach)),
      ),
    ).toBe("permission_denied");
    const ended = await community.endLiveSession(
      { idempotencyKey: idem(), liveId: live.id },
      as(W.headCoach),
    );
    expect(ended.state).toBe("ended");
    const days = (new Date(ended.replayUntil!).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    const replay = await community.liveSession({ liveId: live.id }, as(W.guardian));
    expect(replay.playback?.url).toContain("fake_replay_");
    expect(
      await code(
        community.addComment(
          { idempotencyKey: idem(), targetType: "live", targetId: live.id, body: "Late" },
          as(W.guardian),
        ),
      ),
    ).toBe("permission_denied");

    // Past the window the replay is deleted at the provider.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const r = await em.findOneOrFail(LiveRow, { id: live.id as never });
      r.replayUntil = new Date(Date.now() - 60_000);
      await em.flush();
    });
    const purged = await purgeTenant(W.tenantId);
    expect(purged.replays).toBe(1);
    expect(fakeVideo.wasDeleted(row.streamRef ? `fake_replay_${row.streamRef}` : "")).toBe(true);
    const gone = await community.liveSession({ liveId: live.id }, as(W.guardian));
    expect(gone.playback).toBeNull();
  });

  it("another team's family never sees the session", async () => {
    // A U12 athlete has no photo consent, so the starter confirms the camera excludes them.
    const live = await start(W.owner, W.u12.path, { cameraExcludesConfirmed: true });
    expect(await code(community.liveSession({ liveId: live.id }, as(W.guardian)))).toBe(
      "not_found",
    );
    const list = await community.liveSessions(as(W.guardian));
    expect(list.sessions.map((s) => s.id)).not.toContain(live.id);
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.owner));
  });

  it("with the replay window at 0 the replay is deleted when the stream ends", async () => {
    await setSetting(W, "community.live.replayDays", 0);
    const live = await start(W.owner, W.rootPath, { cameraExcludesConfirmed: true });
    const ended = await community.endLiveSession(
      { idempotencyKey: idem(), liveId: live.id },
      as(W.owner),
    );
    expect(ended.replayUntil).toBeNull();
    expect(fakeVideo.wasDeleted(`fake_replay_fake_stream_${live.id}`)).toBe(true);
    await setSetting(W, "community.live.replayDays", 7);
  });
});

/*
 * Owner decision CD-18 (2026-11-11): a child-safety report pauses a live stream for viewers at
 * once; only the safeguarding lead (`community.oversee`) resumes or ends it.
 */
describe("a child-safety report pauses a live stream", () => {
  const report = (who: CommunityWorld["owner"], liveId: string, reason: string) =>
    community.reportContent(
      { idempotencyKey: idem(), targetType: "live", targetId: liveId, reason },
      as(who),
    );
  const decide = (who: CommunityWorld["owner"], liveId: string, action: string, reason = "") =>
    community.decideModeration(
      { idempotencyKey: idem(), targetType: "live", targetId: liveId, action, reason },
      as(who),
    );
  const watch = (who: CommunityWorld["owner"], liveId: string) =>
    community.liveSession({ liveId }, as(who));

  it("an ordinary report does not pause it", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await report(W.guardian, live.id, "inappropriate");
    const seen = await watch(W.otherGuardian, live.id);
    expect(seen.paused).toBe(false);
    expect(seen.playback).not.toBeNull();
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
  });

  it("a child-safety report pauses it for viewers; the broadcaster sees it is paused", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    const r = await report(W.guardian, live.id, "child_safety");
    expect(r.held).toBe(true);
    for (const who of [W.otherGuardian, W.headCoach, W.owner]) {
      const seen = await watch(who, live.id);
      expect(seen).toMatchObject({ state: "live", paused: true, playback: null });
      // The academy owner may end (never resume) a paused stream; nobody else but the lead.
      expect(seen.canEnd).toBe(who === W.owner);
      expect(seen.canComment).toBe(false);
    }
    // No comments or reactions while paused.
    expect(
      await code(
        community.addComment(
          { idempotencyKey: idem(), targetType: "live", targetId: live.id, body: "?" },
          as(W.otherGuardian),
        ),
      ),
    ).toBe("permission_denied");
    // The safeguarding lead still sees the stream, to review it — and that read is logged (L4).
    const audit = vi.spyOn(auditRecorded, "publish");
    const viewed = () =>
      audit.mock.calls.filter(
        ([m]) =>
          m.action === "record.viewed" &&
          m.target.type === "community_live" &&
          m.target.id === live.id,
      );
    const lead = await watch(W.dsl, live.id);
    expect(lead.playback).not.toBeNull();
    expect(lead.canEnd).toBe(true);
    expect(viewed()).toHaveLength(1);
    expect(viewed()[0]![0]).toMatchObject({
      actor: { userId: W.dsl.userID },
      reason: "Safeguarding oversight",
    });

    // Nobody but the lead resumes, ends or removes it — not the reporter, the broadcaster or a moderator.
    // (What a member reported is hidden from them, so the reporter gets "not found".)
    expect(
      await code(
        community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.guardian)),
      ),
    ).toBe("not_found");
    expect(await code(decide(W.guardian, live.id, "remove", "x"))).toBe("not_found");
    expect(
      await code(
        community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.otherGuardian)),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach)),
      ),
    ).toBe("permission_denied");
    expect(await code(decide(W.owner, live.id, "approve"))).toBe("permission_denied");
    expect(await code(decide(W.owner, live.id, "remove", "x"))).toBe("permission_denied");

    // The lead resumes it: viewers get the stream back. A running stream is no oversight read.
    await decide(W.dsl, live.id, "approve");
    const back = await watch(W.otherGuardian, live.id);
    expect(back).toMatchObject({ paused: false });
    expect(back.playback).not.toBeNull();
    await watch(W.dsl, live.id);
    expect(viewed()).toHaveLength(1);
    audit.mockRestore();
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
  });

  it("the lead can end a paused stream, and its replay is never shown", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await report(W.guardian, live.id, "child_safety");
    const ended = await community.endLiveSession(
      { idempotencyKey: idem(), liveId: live.id },
      as(W.dsl),
    );
    expect(ended.state).toBe("ended");
    const seen = await watch(W.otherGuardian, live.id);
    expect(seen.playback).toBeNull();
    expect(seen.replayUntil).toBeNull();
    const list = await community.liveSessions(as(W.otherGuardian));
    expect(list.sessions.map((s) => s.id)).not.toContain(live.id);
  });

  it("a child-safety report on a comment does not pause the stream it sits on", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "live", targetId: live.id, body: "Hello" },
      as(W.headCoach),
    );
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "comment", targetId: c.id, reason: "child_safety" },
      as(W.guardian),
    );
    expect((await watch(W.otherGuardian, live.id)).paused).toBe(false);
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
  });
});

/*
 * PR 874 final re-review, N1 to N7: a stream paused for (or reported for) child safety is
 * evidence. Its recording is kept, never a public replay, until the safeguarding lead closes the
 * review; the lead's close never un-pauses; the owner may end a paused stream; a member's report
 * raised again after the lead dismissed it alerts without pausing.
 */
describe("a stream under child-safety review is evidence", () => {
  const report = (who: CommunityWorld["owner"], liveId: string, reason = "child_safety") =>
    community.reportContent(
      { idempotencyKey: idem(), targetType: "live", targetId: liveId, reason },
      as(who),
    );
  const decide = (who: CommunityWorld["owner"], liveId: string, action: string, reason = "") =>
    community.decideModeration(
      { idempotencyKey: idem(), targetType: "live", targetId: liveId, action, reason },
      as(who),
    );
  const rowOf = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(LiveRow, { id: id as never }),
    );
  const deleted = (streamRef: string | null | undefined) =>
    fakeVideo.calls.some((c) => c.op === "deleteStream" && c.ref === streamRef);
  const queueItem = async (who: CommunityWorld["owner"], id: string) =>
    (await community.moderationQueue(as(who))).items.find((i) => i.targetId === id);

  it("N1: with no replay window, a paused stream's recording is still kept until the lead closes", async () => {
    await setSetting(W, "community.live.replayDays", 0);
    try {
      const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
      await report(W.guardian, live.id);
      await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.dsl));
      const ended = await rowOf(live.id);
      expect(deleted(ended.streamRef)).toBe(false);
      expect(ended.replayUntil).toBeNull();
      // No job deletes it, however long it waits.
      await purgeTenant(W.tenantId, new Date(Date.now() + 90 * 86_400_000));
      await setFacts(W, W.adam, { photoConsent: false });
      expect(deleted(ended.streamRef)).toBe(false);
      await setFacts(W, W.adam, { photoConsent: true });
      // The lead closes it: never un-paused, and the copy goes 29 days later (ACA-3163).
      await decide(W.dsl, live.id, "close", "Reviewed");
      const closed = await rowOf(live.id);
      expect(closed.pausedAt).not.toBeNull();
      expect(
        Math.round((closed.replayUntil!.getTime() - closed.reviewClosedAt!.getTime()) / 86_400_000),
      ).toBe(29);
      // Adam's withdrawal above marked the recording "no replay" (M4). The hold kept it while the
      // review was open; once closed it is due at once, so the 28d23h boundary is tested in N2.
      await purgeTenant(W.tenantId, new Date(Date.now() + 29 * 86_400_000));
      expect(deleted(ended.streamRef)).toBe(true);
    } finally {
      await setSetting(W, "community.live.replayDays", 7);
    }
  });

  it("N2: after the lead resumes, the replay is the lead's only; an ended paused stream offers close, not approve", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await report(W.guardian, live.id);
    await decide(W.dsl, live.id, "approve");
    expect((await community.liveSession({ liveId: live.id }, as(W.otherGuardian))).paused).toBe(
      false,
    );
    // ACA-988: resuming is not "Close review". The stream stays in the lead's queue, still under
    // review, with nothing to resume and no review to close while it runs.
    expect((await rowOf(live.id)).reviewClosedAt).toBeNull();
    const running = await queueItem(W.dsl, live.id);
    expect(running).toBeDefined();
    expect(running?.actions).not.toContain("approve");
    expect(running?.actions).not.toContain("close");
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
    // Ended, it is kept as evidence (no deletion window) and offers "Close review".
    const ended = await rowOf(live.id);
    expect(ended.reviewClosedAt).toBeNull();
    expect(ended.replayUntil).toBeNull();
    expect((await queueItem(W.dsl, live.id))?.actions).toContain("close");
    const viewer = await community.liveSession({ liveId: live.id }, as(W.otherGuardian));
    expect(viewer.playback).toBeNull();
    expect(viewer.replayUntil).toBeNull();
    expect((await community.liveSession({ liveId: live.id }, as(W.dsl))).playback).not.toBeNull();
    expect(
      (await community.liveSessions(as(W.otherGuardian))).sessions.map((s) => s.id),
    ).not.toContain(live.id);
    // The lead closes the review: it leaves the queue and the 29-day window starts (ACA-3163).
    await decide(W.dsl, live.id, "close", "Reviewed");
    const closed = await rowOf(live.id);
    expect(closed.reviewClosedAt).not.toBeNull();
    expect(
      Math.round((closed.replayUntil!.getTime() - closed.reviewClosedAt!.getTime()) / 86_400_000),
    ).toBe(29);
    expect(await queueItem(W.dsl, live.id)).toBeUndefined();

    const other = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await report(W.guardian, other.id);
    await community.endLiveSession({ idempotencyKey: idem(), liveId: other.id }, as(W.dsl));
    const item = await queueItem(W.dsl, other.id);
    expect(item?.actions).toContain("close");
    expect(item?.actions).not.toContain("approve");
    expect(await code(decide(W.dsl, other.id, "approve"))).toBe("invalid_argument");

    // ACA-3163 boundary (no consent withdrawn here): the closed evidence is kept at 28 days
    // 23 hours after the close and deleted at 29 days, inside the signed 30.
    await purgeTenant(W.tenantId, new Date(Date.now() + 29 * 86_400_000 - 3_600_000));
    expect(deleted(ended.streamRef)).toBe(false);
    await purgeTenant(W.tenantId, new Date(Date.now() + 29 * 86_400_000));
    expect(deleted(ended.streamRef)).toBe(true);
  });

  it("N3: the same member's report raised again after the lead resumed alerts without pausing", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await report(W.guardian, live.id);
    await decide(W.dsl, live.id, "approve");
    await report(W.guardian, live.id);
    expect((await community.liveSession({ liveId: live.id }, as(W.otherGuardian))).paused).toBe(
      false,
    );
    expect((await queueItem(W.dsl, live.id))?.repeatReports).toBe(1);
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
  });

  it("N4: the academy owner may end a paused stream, never resume it", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await report(W.guardian, live.id);
    expect(await code(decide(W.owner, live.id, "approve"))).toBe("permission_denied");
    expect(
      (await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.owner)))
        .state,
    ).toBe("ended");
  });

  it("N7: a stream reported for child safety after it ended is hidden at once and stays in the lead's queue", async () => {
    const live = await start(W.headCoach, W.u10.path, { cameraExcludesConfirmed: true });
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
    expect(
      (await community.liveSession({ liveId: live.id }, as(W.otherGuardian))).playback,
    ).not.toBeNull();
    await report(W.guardian, live.id);
    // No public replay from now on; nothing for a moderator to do; the recording is kept.
    expect(
      (await community.liveSession({ liveId: live.id }, as(W.otherGuardian))).playback,
    ).toBeNull();
    expect((await queueItem(W.owner, live.id))?.actions).toEqual([]);
    const row = await rowOf(live.id);
    await purgeTenant(W.tenantId, new Date(Date.now() + 90 * 86_400_000));
    expect(deleted(row.streamRef)).toBe(false);
    expect((await queueItem(W.dsl, live.id))?.actions).toContain("close");
    await decide(W.dsl, live.id, "close", "Reviewed");
    expect(await queueItem(W.dsl, live.id)).toBeUndefined();
  });
});
