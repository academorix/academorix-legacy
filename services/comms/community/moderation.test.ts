import { beforeAll, describe, expect, it, vi } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../care/safety/test-world";
import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import * as notify from "./notify";
import { communityWorld, post, type CommunityWorld } from "./test-world";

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
    const lead = vi.spyOn(notify, "overseerIds").mockResolvedValue([W.dsl.userID]);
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
