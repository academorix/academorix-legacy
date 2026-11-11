import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, iam, safety } from "~encore/clients";

import { code } from "../../care/safety/test-world";
import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { PostRow } from "./entities";
import * as fanout from "./fanout";
import * as notify from "./notify";
import { resetReadinessCache } from "./readiness";
import { getOrm } from "./orm";
import { communityWorld, post, setSetting, type CommunityWorld } from "./test-world";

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
    ).toBe(30);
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
    const rota = vi.spyOn(safety, "dslRotaMembers").mockResolvedValue({ userIds: [] });
    try {
      const p = await post(W.coach, W.u10.path, { body: "No rota" });
      await report(W.guardian, "post", p.id);
      expect(reviewsOf(sent).at(-1)?.recipientUserIds).toEqual([W.owner.userID]);
      rota.mockRejectedValue(new Error("safety down"));
      const q = await post(W.coach, W.u10.path, { body: "Lookup fails" });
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
    ).toBe(30);
  });
});
