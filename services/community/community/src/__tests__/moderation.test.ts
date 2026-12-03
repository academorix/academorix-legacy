import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, files, iam, identity, notifications, safety } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { handOffConcern, reconcileConcerns } from "../modules/moderation/services/concerns.service";
import { PostRow, ReportRow } from "../database/entities/entities";
import * as fanout from "../modules/realtime/listeners/fanout.listener";
import * as notify from "../modules/feed/services/notify.service";
import { resetReadinessCache } from "../modules/access/actions/readiness.action";
import { getOrm } from "../database/orm";
import { communityWorld, post, setFacts, setSetting, type CommunityWorld } from "./test-world";
import { syntheticName } from "../../../../platform/service-kit/synthetic-auth";

/*
 * PR 874 review, finding 3: who may clear a held item. Nobody approves or restores their own;
 * a child-safety item is cleared only by the safeguarding lead (restricted `community.oversee`);
 * every child-safety report reaches the safeguarding lead rota, with or without a tagged child.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

const decide = (who: AuthData, targetType: string, targetId: string, action: string, reason = "") =>
  community.decideModeration(
    { idempotencyKey: idem(), targetType, targetId, action, reason },
    as(who),
  );

const report = (who: AuthData, targetType: string, targetId: string, reason = "child_safety") =>
  community.reportContent({ idempotencyKey: idem(), targetType, targetId, reason }, as(who));

beforeAll(async () => {
  W = await communityWorld("cmmod");
});

describe("child-safety holds", () => {
  it("a moderator can't clear one; the safeguarding lead can", async () => {
    const p = await post(W.coach, W.u10.path, { taggedAthleteIds: [W.adam] });
    expect((await report(W.guardian, "post", p.id)).held).toBe(true);
    expect(await code(decide(W.owner, "post", p.id, "approve"))).toBe("permission_denied");
    expect(await code(decide(W.admin, "post", p.id, "approve"))).toBe("permission_denied");
    expect((await decide(W.dsl, "post", p.id, "approve")).state).toBe("published");
  });

  it("a moderator's escalation is also only cleared by the safeguarding lead", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Escalate me" });
    expect((await decide(W.admin, "post", p.id, "escalate", "Looks wrong")).state).toBe("held");
    expect(await code(decide(W.owner, "post", p.id, "approve"))).toBe("permission_denied");
    // Removing is always open to a moderator.
    expect((await decide(W.owner, "post", p.id, "remove", "Taken down")).state).toBe("removed");
    expect(await code(decide(W.owner, "post", p.id, "restore"))).toBe("permission_denied");
    expect((await decide(W.dsl, "post", p.id, "restore")).state).toBe("published");
  });

  it("a moderator can't approve their own reported post, with no child-safety angle at all", async () => {
    const p = await post(W.owner, W.rootPath, { body: "My own, reported as spam" });
    await report(W.guardian, "post", p.id, "spam");
    expect(await code(decide(W.owner, "post", p.id, "approve"))).toBe("permission_denied");
    // Another moderator can.
    expect((await decide(W.admin, "post", p.id, "approve")).state).toBe("published");
  });

  it("nobody approves or restores their own item", async () => {
    const p = await post(W.owner, W.rootPath, { body: "Mine" });
    await report(W.guardian, "post", p.id);
    expect(await code(decide(W.owner, "post", p.id, "approve"))).toBe("permission_denied");
    await decide(W.admin, "post", p.id, "remove", "Removed");
    expect(await code(decide(W.owner, "post", p.id, "restore"))).toBe("permission_denied");
  });

  it("a post its author deleted is not restored by a moderator or the lead", async () => {
    const p = await post(W.coach, W.u10.path, { body: "I'll delete this" });
    await community.deletePost({ idempotencyKey: idem(), postId: p.id }, as(W.coach));
    expect(await code(decide(W.owner, "post", p.id, "restore"))).toBe("permission_denied");
    expect(await code(decide(W.dsl, "post", p.id, "restore"))).toBe("permission_denied");
  });

  it("every child-safety report reaches the safeguarding lead, with no tagged child too", async () => {
    // The rota as IAM answers it (the test world's grants are not stored in IAM).
    const lead = vi
      .spyOn(iam, "permissionHolders")
      .mockImplementation(async (req: { permission: string }) => ({
        holders:
          req.permission === "community.oversee"
            ? [{ userId: W.dsl.userID } as never]
            : [{ userId: W.owner.userID } as never],
      }));
    const sent = vi.spyOn(notify, "sendNotices");
    try {
      const reviews = () =>
        sent.mock.calls.flatMap(([n]) => n).filter((n) => n.kind === "safety_review");

      // A text post with nobody tagged.
      const text = await post(W.coach, W.u10.path, { body: "No tags" });
      const r = await report(W.guardian, "post", text.id);
      expect(r.held).toBe(true);
      expect(reviews()).toHaveLength(1);
      expect(reviews()[0]).toMatchObject({
        recipientUserIds: [W.dsl.userID],
        data: { targetType: "post", targetId: text.id },
      });

      // A comment.
      const host = await post(W.coach, W.u10.path, { body: "Host" });
      const c = await community.addComment(
        { idempotencyKey: idem(), targetType: "post", targetId: host.id, body: "A comment" },
        as(W.headCoach),
      );
      await report(W.guardian, "comment", c.id);
      expect(reviews()).toHaveLength(2);
      expect(reviews()[1]!.data).toEqual({ targetType: "comment", targetId: c.id });

      // An ordinary report tells no safeguarding lead.
      const other = await post(W.coach, W.u10.path, { body: "Spam?" });
      await report(W.guardian, "post", other.id, "spam");
      expect(reviews()).toHaveLength(2);

      // A moderator's escalation does.
      await decide(W.admin, "post", other.id, "escalate", "Second look");
      expect(reviews()).toHaveLength(3);
      // Fixed wording only: nothing but ids travels.
      for (const n of reviews())
        expect(Object.keys(n.data).sort()).toEqual(["targetId", "targetType"]);
    } finally {
      lead.mockRestore();
      sent.mockRestore();
    }
  });
});

/*
 * PR 874 re-review, findings C and D: an item under review can't be taken out of the queue by its
 * author, and a moderator's removal of a child-safety item leaves the review open for the lead.
 */
describe("reviews stay open until the right person closes them", () => {
  const queueItem = async (who: AuthData, id: string) =>
    (await community.moderationQueue(as(who))).items.find((i) => i.targetId === id);
  const row = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: id as never }),
    );

  it("an author can't delete a post or comment while it is under review", async () => {
    const reported = await post(W.coach, W.u10.path, { body: "Reported" });
    await report(W.guardian, "post", reported.id, "spam");
    expect(
      await code(
        community.deletePost({ idempotencyKey: idem(), postId: reported.id }, as(W.coach)),
      ),
    ).toBe("failed_precondition");
    const escalated = await post(W.coach, W.u10.path, { body: "Escalated" });
    await decide(W.admin, "post", escalated.id, "escalate", "Look");
    expect(
      await code(
        community.deletePost({ idempotencyKey: idem(), postId: escalated.id }, as(W.coach)),
      ),
    ).toBe("failed_precondition");
    const host = await post(W.coach, W.u10.path, { body: "Host" });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: host.id, body: "Comment" },
      as(W.headCoach),
    );
    await report(W.guardian, "comment", c.id);
    expect(
      await code(
        community.deleteComment({ idempotencyKey: idem(), commentId: c.id }, as(W.headCoach)),
      ),
    ).toBe("failed_precondition");
    // Still in the queue.
    expect(await queueItem(W.dsl, reported.id)).toBeDefined();
    expect(await queueItem(W.dsl, escalated.id)).toBeDefined();
  });

  it("a moderator's removal of a child-safety item leaves it in the lead's queue; the lead closes it", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Child safety" });
    await report(W.guardian, "post", p.id);
    // The moderator may remove it, never clear it.
    expect((await queueItem(W.admin, p.id))?.actions).toEqual(["remove"]);
    expect((await decide(W.admin, "post", p.id, "remove", "Taken down")).state).toBe("removed");
    const removed = await row(p.id);
    // Evidence: the media window waits for the review.
    expect(removed.mediaPurgeAt?.getTime()).toBe(removed.retainUntil?.getTime());
    // Still open: the moderator sees nothing they can do; the lead can close or restore it.
    expect((await queueItem(W.admin, p.id))?.actions).toEqual([]);
    expect((await queueItem(W.dsl, p.id))?.actions).toEqual(expect.arrayContaining(["close"]));
    expect(await code(decide(W.admin, "post", p.id, "close"))).toBe("permission_denied");
    await decide(W.dsl, "post", p.id, "close", "Reviewed");
    expect(await queueItem(W.dsl, p.id)).toBeUndefined();
    const closed = await row(p.id);
    expect(
      Math.round((closed.mediaPurgeAt!.getTime() - closed.removedAt!.getTime()) / 86_400_000),
    ).toBe(29); // inside the signed 30 (ACA-3163, c4f85e55d1)
  });

  it("an escalated item a moderator removed stays open until the lead closes it", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Escalated then removed" });
    await decide(W.admin, "post", p.id, "escalate", "Look");
    await decide(W.owner, "post", p.id, "remove", "Down");
    expect((await queueItem(W.dsl, p.id))?.actions).toEqual(expect.arrayContaining(["close"]));
    await decide(W.dsl, "post", p.id, "close", "Reviewed");
    expect(await queueItem(W.dsl, p.id)).toBeUndefined();
  });

  it("an ordinary report: a moderator keeps it up (approve) or removes it, and that closes it", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Ordinary" });
    await report(W.guardian, "post", p.id, "spam");
    expect((await queueItem(W.admin, p.id))?.actions).toEqual(["approve", "remove", "escalate"]);
    expect((await decide(W.admin, "post", p.id, "approve")).state).toBe("published");
    expect(await queueItem(W.admin, p.id)).toBeUndefined();
  });

  it("a running stream with an ordinary report offers remove and escalate, never approve", async () => {
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        title: "Match",
        cameraExcludesConfirmed: true,
      },
      as(W.headCoach),
    );
    await report(W.guardian, "live", live.id, "spam");
    expect((await queueItem(W.owner, live.id))?.actions).toEqual(["remove", "escalate"]);
    await community.endLiveSession({ idempotencyKey: idem(), liveId: live.id }, as(W.headCoach));
  });
});

describe("the safeguarding lead's notice (finding E)", () => {
  const reviewsOf = (sent: ReturnType<typeof vi.spyOn>) =>
    (sent.mock.calls as [notify.Notice[]][])
      .flatMap(([n]) => n)
      .filter((n) => n.kind === "safety_review");

  it("every child-safety report notifies again, even on an item the lead cleared", async () => {
    const holders = vi
      .spyOn(iam, "permissionHolders")
      .mockResolvedValue({ holders: [{ userId: W.owner.userID } as never] });
    const sent = vi.spyOn(notify, "sendNotices");
    try {
      const p = await post(W.coach, W.u10.path, { body: "Twice" });
      await report(W.guardian, "post", p.id);
      await decide(W.dsl, "post", p.id, "approve");
      await report(W.otherGuardian, "post", p.id);
      const r = reviewsOf(sent);
      expect(r).toHaveLength(2);
      expect(r[0]!.dedupe).not.toBe(r[1]!.dedupe);
    } finally {
      holders.mockRestore();
      sent.mockRestore();
    }
  });

  it("an academy with nobody on the rota, or a failed lookup, tells its moderators", async () => {
    const sent = vi.spyOn(notify, "sendNotices");
    const holders = vi
      .spyOn(iam, "permissionHolders")
      .mockResolvedValue({ holders: [{ userId: W.owner.userID } as never] });
    // Posting is refused while the rota is empty or unreadable (the release gate, `readiness.ts`; its answer is kept
    // 60 s, so a post could slip through on a fast box while an earlier test's count was still fresh, and not on a slow
    // runner). The gate stops NEW content only: reporting is not gated, and it is the report's notice that is under
    // test. So the posts are made first, with the rota as the world has it, and only then does the rota go away.
    resetReadinessCache();
    const p = await post(W.coach, W.u10.path, { body: "No rota" });
    const q = await post(W.coach, W.u10.path, { body: "Lookup fails" });
    const rota = vi.spyOn(safety, "dslRotaMembers").mockResolvedValue({ userIds: [] });
    try {
      await report(W.guardian, "post", p.id);
      expect(reviewsOf(sent).at(-1)?.recipientUserIds).toEqual([W.owner.userID]);
      rota.mockRejectedValue(new Error("safety down"));
      await report(W.guardian, "post", q.id);
      expect(reviewsOf(sent).at(-1)?.recipientUserIds).toEqual([W.owner.userID]);
    } finally {
      rota.mockRestore();
      holders.mockRestore();
      sent.mockRestore();
      resetReadinessCache();
    }
  });
});

describe("who hears a decision (finding H)", () => {
  it("a decision on a post held since it was made is announced to its author only", async () => {
    const announce = vi.spyOn(fanout.hub, "publish").mockResolvedValue(undefined);
    try {
      await setSetting(W, "community.posting.athletes", true);
      const held = await post(W.teen, W.u10.path, { body: "Held from the start" });
      expect(held.state).toBe("held");
      await decide(W.admin, "post", held.id, "remove", "Not suitable");
      const frames = announce.mock.calls
        .map(([, e]) => e as { targetId: string; onlyUserIds?: string[] })
        .filter((e) => e.targetId === held.id);
      expect(frames.at(-1)?.onlyUserIds).toEqual([W.teen.userID]);
    } finally {
      announce.mockRestore();
      await setSetting(W, "community.posting.athletes", false);
    }
  });
});

describe("N5: an escalated post's media waits for the lead", () => {
  it("a moderator's removal of an escalated post keeps the media until the lead closes", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Escalated, no report" });
    await decide(W.admin, "post", p.id, "escalate", "Look");
    await decide(W.owner, "post", p.id, "remove", "Down");
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: p.id as never }),
    );
    expect(row.mediaPurgeAt?.getTime()).toBe(row.retainUntil?.getTime());
    await decide(W.dsl, "post", p.id, "close", "Reviewed");
    const closed = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(PostRow, { id: p.id as never }),
    );
    expect(
      Math.round((closed.mediaPurgeAt!.getTime() - closed.removedAt!.getTime()) / 86_400_000),
    ).toBe(29); // inside the signed 30 (ACA-3163, c4f85e55d1)
  });
});

/*
 * Review 2026-11-12, B1: the author of an item under child-safety review is never told so. No
 * hold reason and no removal reason reaches them (the apps then say only that a moderator is
 * checking it); the moderators and the safeguarding lead still read the reason.
 */
describe("B1: the author is not told about a child-safety report", () => {
  const mine = (who: AuthData, id: string) => community.communityPost({ postId: id }, as(who));
  const queueItem = async (who: AuthData, id: string) =>
    (await community.moderationQueue(as(who))).items.find((i) => i.targetId === id);

  it("a post reported for child safety reads as held with no reason to its author", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Reported for safety" });
    await report(W.guardian, "post", p.id);
    const own = await mine(W.coach, p.id);
    expect(own.state).toBe("held");
    expect(own.holdReason).toBeNull();
    // The reviewers still see why.
    expect((await queueItem(W.dsl, p.id))?.holdReason).toBe("child_safety");
    expect((await queueItem(W.admin, p.id))?.post?.holdReason).toBe("child_safety");
  });

  it("a post held for ordinary reports hides that reason once it is sent to the safeguarding lead", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Threshold first" });
    await setSetting(W, "community.reportThreshold", 1);
    try {
      await report(W.otherGuardian, "post", p.id, "spam");
      expect((await mine(W.coach, p.id)).holdReason).toBe("reports");
      await decide(W.admin, "post", p.id, "escalate", "Look at this one");
      expect((await mine(W.coach, p.id)).holdReason).toBeNull();
    } finally {
      await setSetting(W, "community.reportThreshold", 3);
    }
  });

  it("once a moderator removes it, the author no longer finds it (so no removal reason either)", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Removed under review" });
    await report(W.guardian, "post", p.id);
    await decide(W.admin, "post", p.id, "remove", "Reported as a risk to a child");
    expect(await code(mine(W.coach, p.id))).toBe("not_found");
  });

  it("an escalated post tells its author nothing either", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Escalated quietly" });
    await decide(W.admin, "post", p.id, "escalate", "Look at this");
    expect((await mine(W.coach, p.id)).holdReason).toBeNull();
  });

  it("a comment reported for child safety reads as held with no reason to its author", async () => {
    const host = await post(W.coach, W.u10.path, { body: "Host for a comment" });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: host.id, body: "A reply" },
      as(W.headCoach),
    );
    await report(W.guardian, "comment", c.id);
    const list = await community.communityComments(
      { targetType: "post", targetId: host.id },
      as(W.headCoach),
    );
    const own = list.comments.find((x) => x.id === c.id);
    expect(own?.state).toBe("held");
    expect(own?.holdReason).toBeNull();
    expect((await queueItem(W.dsl, c.id))?.holdReason).toBe("child_safety");
  });

  it("a moderator's own item under child-safety review is not in their own queue", async () => {
    const p = await post(W.admin, W.rootPath, { body: "A moderator's own post" });
    await report(W.guardian, "post", p.id);
    expect(await queueItem(W.admin, p.id)).toBeUndefined();
    expect(await queueItem(W.dsl, p.id)).toBeDefined();
    expect((await mine(W.admin, p.id)).holdReason).toBeNull();
  });
});

/*
 * Review 2026-11-12, H1 / S1: a photo belongs to one post for good. Putting the same file on a new
 * post used to re-own it: the held post's photo stopped signing for the safeguarding lead, left
 * that post's purge, and was published again.
 */
describe("H1: a photo on a post can't be put on another post", () => {
  /** A scanned-clean community photo uploaded by `who` (the scan itself is the files service's). */
  async function photo(who: AuthData) {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "community_media",
        name: "match.png",
        mime: "image/png",
        sizeBytes: 4,
      },
      as(who),
    );
    await withTenant(await filesOrm(), who, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      row.status = "clean";
    });
    return r.file.id;
  }
  const ownerOf = async (who: AuthData, fileId: string) =>
    withTenant(await filesOrm(), who, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: fileId as never });
      return row.ownerId ?? null;
    });

  it("the photo of a post held for child safety stays with it", async () => {
    const fileId = await photo(W.coach);
    const first = await post(W.coach, W.u10.path, {
      body: "With a photo",
      fileIds: [fileId],
      noAthletesConfirmed: true,
    });
    expect(await ownerOf(W.coach, fileId)).toBe(first.id);
    await report(W.guardian, "post", first.id);

    // The author tries to publish the same photo again on a new post.
    expect(
      await code(
        post(W.coach, W.u10.path, {
          body: "The same photo again",
          fileIds: [fileId],
          noAthletesConfirmed: true,
        }),
      ),
    ).toBe("not_found");
    expect(await ownerOf(W.coach, fileId)).toBe(first.id);
    // The files service refuses it too, whoever asks.
    expect(
      await code(
        files.attachFiles({ fileIds: [fileId], ownerId: "cpo_other", readers: [] }, as(W.coach)),
      ),
    ).toBe("not_found");
    expect(await ownerOf(W.coach, fileId)).toBe(first.id);
    // Attaching it to the post that already owns it is a no-op (a retried request).
    await files.attachFiles({ fileIds: [fileId], ownerId: first.id, readers: [] }, as(W.coach));
    expect(await ownerOf(W.coach, fileId)).toBe(first.id);
  });

  it("the same goes for a removed post's photo and for a published one", async () => {
    const fileId = await photo(W.coach);
    const first = await post(W.coach, W.u10.path, {
      body: "Removed later",
      fileIds: [fileId],
      noAthletesConfirmed: true,
    });
    await decide(W.admin, "post", first.id, "remove", "Not for here");
    expect(
      await code(
        post(W.coach, W.u10.path, { body: "Again", fileIds: [fileId], noAthletesConfirmed: true }),
      ),
    ).toBe("not_found");
    const other = await photo(W.coach);
    await post(W.coach, W.u10.path, { body: "Up", fileIds: [other], noAthletesConfirmed: true });
    expect(
      await code(
        post(W.coach, W.u10.path, { body: "Twice", fileIds: [other], noAthletesConfirmed: true }),
      ),
    ).toBe("not_found");
  });
});

/*
 * Review 2026-11-12, S11: "moderation needed" goes only to moderators whose grant covers the
 * item's node; one of another branch can't open it and is not told.
 */
describe("S11: moderation notices follow the item's node", () => {
  it("iam is asked for moderators covering the item, and only they are told", async () => {
    const otherBranchModerator = "usr_otherbranchmod01";
    const holders = vi
      .spyOn(iam, "permissionHolders")
      .mockImplementation(async (req: { permission: string; coversPath?: string }) => ({
        holders:
          req.permission !== "community.moderate"
            ? []
            : req.coversPath
              ? // As iam answers it: grants at or above the node.
                [{ userId: W.owner.userID } as never]
              : [{ userId: W.owner.userID } as never, { userId: otherBranchModerator } as never],
      }));
    const sent = vi.spyOn(notify, "sendNotices");
    try {
      const p = await post(W.coach, W.u10.path, { body: "Report me" });
      await report(W.guardian, "post", p.id, "child_safety");
      const asked = holders.mock.calls
        .map(([req]) => req as { permission: string; coversPath?: string })
        .filter((r) => r.permission === "community.moderate");
      expect(asked).toContainEqual({
        permission: "community.moderate",
        coversPath: p.audience.scopePath,
      });
      const needed = sent.mock.calls
        .flatMap(([n]) => n)
        .filter((n) => n.kind === "moderation_needed" && n.data.targetId === p.id);
      expect(needed).toHaveLength(1);
      expect(needed[0]!.recipientUserIds).toEqual([W.owner.userID]);
    } finally {
      holders.mockRestore();
      sent.mockRestore();
    }
  });
});

/*
 * Review 2026-11-12, S8: a post held because a tagged child's consent was withdrawn shows its
 * photos to nobody — not the author, a moderator or the safeguarding lead — until consent is back.
 */
describe("S8: a post held for withdrawn consent signs no media", () => {
  async function photo(who: AuthData) {
    const r = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "community_media",
        name: "team.png",
        mime: "image/png",
        sizeBytes: 4,
      },
      as(who),
    );
    await withTenant(await filesOrm(), who, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      row.status = "clean";
    });
    return r.file.id;
  }

  it("the author, a moderator and the lead see the post without its photo", async () => {
    const p = await post(W.coach, W.u10.path, {
      body: "Team photo",
      fileIds: [await photo(W.coach)],
      taggedAthleteIds: [W.kid1],
    });
    expect(p.media).toHaveLength(1);
    const signed = vi.spyOn(files, "ownedFileUrls");
    try {
      await setFacts(W, W.kid1, { photoConsent: false, firstName: "Kid1" });
      const mine = await community.communityPost({ postId: p.id }, as(W.coach));
      expect(mine).toMatchObject({ state: "held", holdReason: "consent_withdrawn", media: [] });
      for (const who of [W.owner, W.dsl]) {
        const item = (await community.moderationQueue(as(who))).items.find(
          (i) => i.targetId === p.id,
        );
        expect(item?.post?.media ?? []).toEqual([]);
      }
      const oversight = await community.communityOversightPost({ postId: p.id }, as(W.dsl));
      expect(oversight.post.media).toEqual([]);
      const asked = signed.mock.calls.flatMap(([req]) => req.items.map((x) => x.ownerId));
      expect(asked).not.toContain(p.id);
    } finally {
      signed.mockRestore();
      await setFacts(W, W.kid1, { photoConsent: true, firstName: "Kid1" });
    }
  });
});

/*
 * Review 2026-11-12, M1: every child-safety report and escalation opens a safeguarding case,
 * whoever reports it and whether or not a child is tagged. The hand-off runs as the system (the
 * reporter's relation to the child is not asked) and carries ids only.
 */
describe("M1: a child-safety report always opens a safeguarding case", () => {
  const cases = async () => {
    const q = await safety.safeguardingCases(as(W.dsl));
    return [...q.queue, ...q.closed];
  };
  it("an untagged post reported by a parent with no child in it opens a case that names no athlete", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Nobody tagged" });
    const before = (await cases()).length;
    await report(W.otherGuardian, "post", p.id);
    const all = await cases();
    expect(all.length).toBe(before + 1);
    expect(
      all.filter((c) => c.raisedByName === "Academy community" && c.athleteId === null).length,
    ).toBeGreaterThanOrEqual(1);
    // The reporter is never named on the case.
    expect(all.map((c) => c.raisedByName)).not.toContain(syntheticName(W.otherGuardian));
  });

  /*
   * CD-26 (owner, 2026-11-12): the safeguarding lead rota sees who reported; nobody else does.
   * Test-world members are synthetic, so identity's directory is stubbed for the reporter.
   */
  it("the lead rota sees who reported, audited; a reader the lead adds and every notice do not", async () => {
    const reporterName = "Khalid Reporter";
    const dir = vi.spyOn(identity, "userDirectory").mockImplementation(async ({ userIds }) => ({
      users: userIds
        .filter((id) => id === W.otherGuardian.userID)
        .map((userId) => ({
          userId,
          name: reporterName,
          email: "r@example.invalid",
          emailVerified: true,
        })),
    }));
    const sent = vi.spyOn(notifications, "emitIntents");
    const audits = vi.spyOn(auditRecorded, "publish");
    try {
      const p = await post(W.coach, W.u10.path, { body: "Reported, CD-26" });
      const before = new Set((await cases()).map((c) => c.id));
      await report(W.otherGuardian, "post", p.id);
      const opened = (await cases()).filter((c) => !before.has(c.id));
      expect(opened).toHaveLength(1);
      const caseId = opened[0]!.id;
      // The list never carries it.
      expect(opened[0]).not.toHaveProperty("reportedByName");

      // No notice (to the rota, the moderators or anyone) names the reporter or carries their id
      // outside its own recipient field.
      const notices = sent.mock.calls.flatMap(([req]) => req.intents);
      expect(notices.length).toBeGreaterThan(0);
      for (const n of notices) {
        const { recipientUserId: _to, ...rest } = n;
        const text = JSON.stringify(rest);
        expect(text).not.toContain(reporterName);
        expect(text).not.toContain(syntheticName(W.otherGuardian));
        expect(text).not.toContain(W.otherGuardian.userID);
      }

      // The rota sees the name on opening the case, and the reveal is audited as record.viewed.
      audits.mockClear();
      const lead = await safety.safeguardingCase({ id: caseId }, as(W.dsl));
      expect(lead.raisedByName).toBe("Academy community");
      expect(lead.reportedByName).toBe(reporterName);
      expect(dir).toHaveBeenCalledWith({ userIds: [W.otherGuardian.userID] });
      const viewed = audits.mock.calls
        .map(([m]) => m)
        .filter((m) => m.action === "record.viewed" && m.target.id === caseId);
      expect(viewed).toHaveLength(1);
      expect(viewed[0]!.actor.userId).toBe(W.dsl.userID);
      expect(JSON.stringify(viewed[0])).not.toContain(reporterName);

      // A reader the lead adds reads the case without the name, and nothing is audited as a reveal.
      await safety.updateSafeguardingCase(
        {
          idempotencyKey: idem(),
          caseId,
          note: "Adding the head coach",
          addReader: W.headCoach.userID,
        },
        as(W.dsl),
      );
      audits.mockClear();
      const added = await safety.safeguardingCase({ id: caseId }, as(W.headCoach));
      expect(added.raisedByName).toBe("Academy community");
      expect(added).not.toHaveProperty("reportedByName");
      expect(
        audits.mock.calls.filter(([m]) => m.action === "record.viewed" && m.target.id === caseId),
      ).toHaveLength(0);

      // An erased reporter: the lead sees that the account is gone, never a stale name.
      dir.mockResolvedValueOnce({ users: [] });
      const gone = await safety.safeguardingCase({ id: caseId }, as(W.dsl));
      expect(gone.reportedByName).toBeNull();
    } finally {
      dir.mockRestore();
      sent.mockRestore();
      audits.mockRestore();
    }
  });

  it("a post tagging another family's child opens a case about that child", async () => {
    const p = await post(W.coach, W.u10.path, {
      body: "Tagged",
      taggedAthleteIds: [W.adam],
      noAthletesConfirmed: false,
    });
    const before = (await cases()).filter((c) => c.athleteId === W.adam).length;
    await report(W.otherGuardian, "post", p.id);
    expect((await cases()).filter((c) => c.athleteId === W.adam).length).toBe(before + 1);
  });

  it("a comment's report carries the tags of the post it sits on", async () => {
    const host = await post(W.coach, W.u10.path, { body: "Host", taggedAthleteIds: [W.kid1] });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: host.id, body: "A comment" },
      as(W.headCoach),
    );
    const before = (await cases()).filter((x) => x.athleteId === W.kid1).length;
    await report(W.otherGuardian, "comment", c.id);
    expect((await cases()).filter((x) => x.athleteId === W.kid1).length).toBe(before + 1);
  });

  it("an escalation opens a case whose summary carries ids only, never the moderator's words", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Escalated, no tags" });
    const before = new Set((await cases()).map((c) => c.id));
    await decide(W.admin, "post", p.id, "escalate", "My private reason for the lead");
    const opened = (await cases()).filter((c) => !before.has(c.id));
    expect(opened).toHaveLength(1);
    const detail = await safety.safeguardingCase({ id: opened[0]!.id }, as(W.dsl));
    expect(detail.summary).toContain(p.id);
    expect(detail.summary).not.toContain("My private reason");
  });

  it("the same report key handed off twice opens one case (the system caller keeps a fixed identity)", async () => {
    const input = {
      key: `retry-${idem()}`,
      athleteId: null,
      raisedBy: W.guardian.userID,
      summary: "Reported in the academy community as a child-safety concern (post pst_x).",
    };
    const before = (await cases()).length;
    const first = await handOffConcern(W.tenantId, input);
    const again = await handOffConcern(W.tenantId, input);
    expect(first).toBeTruthy();
    expect(again).toBe(first);
    expect((await cases()).length).toBe(before + 1);
  });

  it("a failed hand-off still lands the report, and the 15-minute job raises the case", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Hand-off down" });
    const down = vi
      .spyOn(safety, "raiseCommunityConcern")
      .mockRejectedValueOnce(new Error("safety is down"));
    let held = false;
    try {
      held = (await report(W.guardian, "post", p.id)).held;
    } finally {
      down.mockRestore();
    }
    expect(held).toBe(true);
    const row = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
        const mine = await em.find(ReportRow, {
          reporterUserId: W.guardian.userID as never,
          reason: "child_safety",
          state: "open",
          concernRef: null,
        });
        return mine.length;
      });
    expect(await row()).toBeGreaterThanOrEqual(1);
    const before = (await cases()).length;
    const r = await reconcileConcerns(W.tenantId);
    expect(r.raised).toBeGreaterThanOrEqual(1);
    expect(await row()).toBe(0);
    expect((await cases()).length).toBe(before + r.raised);
    // A second run has nothing left to raise.
    expect((await reconcileConcerns(W.tenantId)).raised).toBe(0);
  });
});
