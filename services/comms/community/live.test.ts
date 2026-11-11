import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../care/safety/test-world";
import { idem } from "../../lib/testing";
import { LiveRow } from "./entities";
import { purgeTenant } from "./lifecycle";
import { getOrm } from "./orm";
import { communityWorld, setFacts, setSetting, type CommunityWorld } from "./test-world";
import { fakeVideo, fakeVideoAllowed } from "./video/registry";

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
    expect(ttl).toBeLessThanOrEqual(3600_000);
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
