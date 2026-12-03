import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { LiveRow, PostRow } from "../database/entities/entities";
import {
  onAccountErased,
  purgeTenant,
  STALE_LIVE_HOURS,
} from "../modules/data_lifecycle/actions/lifecycle.action";
import { getOrm } from "../database/orm";
import { communityWorld, post, setFacts, type CommunityWorld } from "./test-world";
import { fakeVideo } from "../modules/live/services/registry.service";

/*
 * PR 874 review, findings 7 and 8: safeguarding evidence is never lost to a job, and media goes
 * when CD-13 says it goes.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });
const DAY = 86_400_000;

const row = async (id: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOne(PostRow, { id: id as never }),
  );
const patch = async (id: string, fn: (p: NonNullable<Awaited<ReturnType<typeof row>>>) => void) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
    fn(await em.findOneOrFail(PostRow, { id: id as never }));
    await em.flush();
  });

const clip = async (who: AuthData, over: Record<string, unknown> = {}) => {
  const up = await community.requestClipUpload({ idempotencyKey: idem() }, as(who));
  const p = await community.createPost(
    {
      idempotencyKey: idem(),
      scopePath: W.u10.path,
      body: "Clip",
      clipAssetRef: up.assetRef,
      ...(over.taggedAthleteIds ? {} : { noAthletesConfirmed: true }),
      ...over,
    },
    as(who),
  );
  return { id: p.id, assetRef: up.assetRef };
};

const decide = (who: AuthData, targetId: string, action: string, reason = "") =>
  community.decideModeration(
    { idempotencyKey: idem(), targetType: "post", targetId, action, reason },
    as(who),
  );

beforeAll(async () => {
  W = await communityWorld("cmkeep");
});

describe("evidence is kept (finding 7)", () => {
  it("an escalated story is not purged at 24 hours; it waits, held, with its media", async () => {
    const story = await clip(W.headCoach, { kind: "story", body: "" });
    await decide(W.admin, story.id, "escalate", "Looks wrong");
    await patch(story.id, (p) => (p.expiresAt = new Date(Date.now() - 60_000)));
    await purgeTenant(W.tenantId);
    const kept = await row(story.id);
    expect(kept).toMatchObject({ state: "held", holdReason: "child_safety" });
    expect(kept!.retainUntil).not.toBeNull();
    expect(kept!.media).toHaveLength(1);
    expect(fakeVideo.wasDeleted(story.assetRef)).toBe(false);
    // Still in the queue, so the safeguarding lead can close it; then the media gets 29 days
    // (ACA-3163: due at 29 so the hourly purge lands inside the signed 30).
    const queue = await community.moderationQueue(as(W.dsl));
    expect(queue.items.map((i) => i.targetId)).toContain(story.id);
    await decide(W.dsl, story.id, "remove", "Reviewed");
    const closed = await row(story.id);
    const days = (closed!.mediaPurgeAt!.getTime() - closed!.removedAt!.getTime()) / DAY;
    expect(Math.round(days)).toBe(29);
  });

  it("a commented story with nothing against it still goes at 24 hours", async () => {
    const story = await clip(W.headCoach, { kind: "story", body: "" });
    await community
      .addComment(
        { idempotencyKey: idem(), targetType: "post", targetId: story.id, body: "Nice" },
        as(W.guardian),
      )
      .catch(() => undefined);
    await patch(story.id, (p) => (p.expiresAt = new Date(Date.now() - 60_000)));
    await purgeTenant(W.tenantId);
    expect(await row(story.id)).toBeNull();
    expect(fakeVideo.wasDeleted(story.assetRef)).toBe(true);
  });

  it("account erasure anonymises a removed post inside retention and keeps evidence media", async () => {
    // Removed by its author: the text record stays for the retention period, the media goes.
    const removed = await clip(W.coach);
    await community.deletePost({ idempotencyKey: idem(), postId: removed.id }, as(W.coach));
    // Under an open report: kept with its media.
    const reported = await clip(W.coach);
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: reported.id, reason: "child_safety" },
      as(W.guardian),
    );
    // Nothing against it: deleted.
    const plain = await post(W.coach, W.u10.path, { body: "Plain" });

    await onAccountErased({ version: 1, userId: W.coach.userID });

    const a = await row(removed.id);
    expect(a).toMatchObject({ state: "removed", authorName: "Deleted user", media: [] });
    expect(fakeVideo.wasDeleted(removed.assetRef)).toBe(true);
    const b = await row(reported.id);
    expect(b).toMatchObject({ authorName: "Deleted user", holdReason: "child_safety" });
    expect(b!.media).toHaveLength(1);
    expect(fakeVideo.wasDeleted(reported.assetRef)).toBe(false);
    expect(await row(plain.id)).toBeNull();
    // Redelivery changes nothing.
    expect((await onAccountErased({ version: 1, userId: W.coach.userID })).tenants).toBe(0);
  });

  it("a minor's comment keeps 7 years when its adult-only post is purged at 2", async () => {
    await setFacts(W, W.teenAthleteId, { age: 16, selfUserId: W.teen.userID, firstName: "Kid5" });
    const p = await post(W.owner, W.rootPath, { body: "Adults only" });
    const orm = await getOrm();
    const t = fromPublicId("tenant", W.tenantId);
    const uuid = fromPublicId("communityPost", p.id);
    // A minor's comment and an adult's, written straight onto the post.
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(
        `INSERT INTO comments (id, tenant_id, target_type, target_id, state, author_user_id, author_kind,
                               author_name, author_minor, body, involves_minor, created_at)
         VALUES (gen_random_uuid(), ?::uuid, 'post', ?::uuid, 'published', ?::uuid, 'athlete', 'Kid5 F.', true, 'From a minor', true, now()),
                (gen_random_uuid(), ?::uuid, 'post', ?::uuid, 'published', ?::uuid, 'staff', 'Adult', false, 'From an adult', false, now())`,
        [
          t,
          uuid,
          fromPublicId("user", W.teen.userID),
          t,
          uuid,
          fromPublicId("user", W.owner.userID),
        ],
      ),
    );
    await decide(W.admin, p.id, "remove", "Old");
    await patch(p.id, (x) => (x.retainUntil = new Date(Date.now() - 60_000)));
    const purged = await purgeTenant(W.tenantId);
    expect(purged.posts).toBeGreaterThanOrEqual(1);
    const left = await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute<{ body: string; years: number }[]>(
        `SELECT body, round(extract(epoch FROM retain_until - now()) / 31557600)::int AS years
           FROM comments WHERE tenant_id = ?::uuid AND target_id = ?::uuid`,
        [t, uuid],
      ),
    );
    expect(left).toEqual([{ body: "From a minor", years: 7 }]);
  });
});

describe("media goes on time (finding 8, CD-13)", () => {
  it("a reported post removed by a moderator loses its media after 29 days, not 7 years", async () => {
    const p = await clip(W.headCoach);
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "inappropriate" },
      as(W.guardian),
    );
    await decide(W.admin, p.id, "remove", "Against the rules");
    const r = await row(p.id);
    expect(Math.round((r!.mediaPurgeAt!.getTime() - r!.removedAt!.getTime()) / DAY)).toBe(29);
    await purgeTenant(W.tenantId, new Date(Date.now() + 29 * DAY));
    expect(fakeVideo.wasDeleted(p.assetRef)).toBe(true);
    expect((await row(p.id))!.media).toEqual([]);
  });

  it("media held for withdrawn consent is deleted after 29 days if the author does nothing", async () => {
    const p = await clip(W.headCoach, { taggedAthleteIds: [W.kid1] });
    await setFacts(W, W.kid1, { photoConsent: false, firstName: "Kid1" });
    const held = await row(p.id);
    expect(held).toMatchObject({ state: "held", holdReason: "consent_withdrawn" });
    expect(Math.round((held!.mediaPurgeAt!.getTime() - Date.now()) / DAY)).toBe(29);
    // ACA-3163 boundary: kept at 28 days 23 hours, deleted at 29 days, never past 30.
    await purgeTenant(W.tenantId, new Date(Date.now() + 29 * DAY - 3_600_000));
    expect(fakeVideo.wasDeleted(p.assetRef)).toBe(false);
    await purgeTenant(W.tenantId, new Date(Date.now() + 29 * DAY));
    expect(fakeVideo.wasDeleted(p.assetRef)).toBe(true);
    expect(await row(p.id)).toMatchObject({ state: "removed", media: [] });
    await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });
  });

  it("withdrawing consent deletes the replays of the child's team", async () => {
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Match",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
    const before = await community.liveSession({ liveId: live.id }, as(W.guardian));
    expect(before.playback).not.toBeNull();
    await setFacts(W, W.adam, { photoConsent: false });
    const l = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(LiveRow, { id: live.id as never }),
    );
    expect(l.replayAssetRef).toBeNull();
    expect(l.replayPurgedAt).not.toBeNull();
    expect(fakeVideo.calls.some((c) => c.op === "deleteStream" && c.ref === l.streamRef)).toBe(
      true,
    );
    await setFacts(W, W.adam, { photoConsent: true });
  });

  /* Review 2026-11-12, M4. */
  it("M4: consent withdrawn while the stream is running: it ends with no replay at all", async () => {
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Running when consent went",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    await setFacts(W, W.adam, { photoConsent: false });
    try {
      const ended = await community.endLiveSession(
        { idempotencyKey: idem(), liveId: live.id },
        as(W.headCoach),
      );
      expect(ended.replayUntil).toBeNull();
      const l = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(LiveRow, { id: live.id as never }),
      );
      expect(l.noReplay).toBe(true);
      expect(l.replayPurgedAt).not.toBeNull();
      expect(fakeVideo.calls.some((c) => c.op === "deleteStream" && c.ref === l.streamRef)).toBe(
        true,
      );
      expect(
        (await community.liveSession({ liveId: live.id }, as(W.guardian))).playback,
      ).toBeNull();
    } finally {
      await setFacts(W, W.adam, { photoConsent: true });
    }
  });

  it("M4: a failed provider delete leaves no playable replay, and the hourly purge deletes it", async () => {
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Provider down at withdrawal",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
    expect(
      (await community.liveSession({ liveId: live.id }, as(W.guardian))).playback,
    ).not.toBeNull();
    const liveRow = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(LiveRow, { id: live.id as never }),
      );
    const down = vi
      .spyOn(fakeVideo, "deleteStream")
      .mockRejectedValue(new Error("provider is down"));
    try {
      await setFacts(W, W.adam, { photoConsent: false });
    } finally {
      down.mockRestore();
    }
    try {
      const marked = await liveRow();
      expect(marked.noReplay).toBe(true);
      // The recording is still at the provider, but nobody is given it.
      expect(marked.replayPurgedAt).toBeNull();
      const seen = await community.liveSession({ liveId: live.id }, as(W.guardian));
      expect(seen.playback).toBeNull();
      expect(seen.replayUntil).toBeNull();
      const list = await community.liveSessions(as(W.guardian));
      expect(list.sessions.map((x) => x.id)).not.toContain(live.id);
      // The next hourly purge deletes it, inside its replay window.
      await purgeTenant(W.tenantId);
      const gone = await liveRow();
      expect(gone.replayPurgedAt).not.toBeNull();
      expect(gone.replayAssetRef).toBeNull();
      expect(fakeVideo.calls.some((c) => c.op === "deleteStream" && c.ref === gone.streamRef)).toBe(
        true,
      );
    } finally {
      await setFacts(W, W.adam, { photoConsent: true });
    }
  });

  it("a stream nobody ended is ended by the job, and its recording is deleted when the window ends", async () => {
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Left on",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    const at = new Date(Date.now() + (STALE_LIVE_HOURS + 1) * 3_600_000);
    const r = await purgeTenant(W.tenantId, at);
    expect(r.liveEnded).toBe(1);
    const ended = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(LiveRow, { id: live.id as never }),
    );
    expect(ended.state).toBe("ended");
    expect(Math.round((ended.replayUntil!.getTime() - at.getTime()) / DAY)).toBe(7);
    // A recording the provider never listed on the row still goes, found by the stream.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const x = await em.findOneOrFail(LiveRow, { id: live.id as never });
      x.replayAssetRef = null;
      await em.flush();
    });
    const later = await purgeTenant(W.tenantId, new Date(at.getTime() + 8 * DAY));
    expect(later.replays).toBeGreaterThanOrEqual(1);
    expect(fakeVideo.calls.some((c) => c.op === "deleteStream" && c.ref === ended.streamRef)).toBe(
      true,
    );
  });
});
