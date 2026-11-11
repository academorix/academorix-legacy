import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../care/safety/test-world";
import { idem } from "../../lib/testing";
import { CommentRow, PostRow, TENANT_TABLES } from "./entities";
import { getOrm } from "./orm";
import { setup, viewerOf } from "./realtime-testing";
import { communityWorld, feedIds, post, type CommunityWorld } from "./test-world";

/*
 * Tenant isolation (service checklist): tenant B gets not_found / nothing for tenant A's posts,
 * comments and live sessions on list / get / write, client-supplied scope paths of another
 * academy are refused, and RLS is fail-closed.
 */

let A: CommunityWorld;
let B: CommunityWorld;
let postA = "";
let commentA = "";

beforeAll(async () => {
  A = await communityWorld("cmisoa");
  B = await communityWorld("cmisob");
  postA = (await post(A.owner, A.rootPath, { body: "A only" })).id;
  commentA = (
    await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: postA, body: "Hello A" },
      { authData: A.guardian },
    )
  ).id;
});

describe("community isolation", () => {
  it("list: B's feed, stories, queue and oversight hold none of A's content", async () => {
    for (const authData of [B.owner, B.headCoach, B.guardian, B.teen])
      expect(await feedIds(authData)).not.toContain(postA);
    expect((await community.communityStories({ authData: B.owner })).groups).toEqual([]);
    const queue = await community.moderationQueue({ authData: B.owner });
    expect(queue.items.map((i) => i.targetId)).not.toContain(postA);
    const oversight = await community.communityOversight({}, { authData: B.dsl });
    expect(oversight.items.map((p) => p.id)).not.toContain(postA);
  });

  it("get / write: B on A's post or comment is not_found", async () => {
    const b = { authData: B.owner };
    expect(await code(community.communityPost({ postId: postA }, b))).toBe("not_found");
    expect(
      await code(community.communityComments({ targetType: "post", targetId: postA }, b)),
    ).toBe("not_found");
    expect(
      await code(
        community.addComment(
          { idempotencyKey: idem(), targetType: "post", targetId: postA, body: "x" },
          b,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        community.setReaction(
          { idempotencyKey: idem(), targetType: "comment", targetId: commentA, emoji: "👏" },
          b,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        community.reportContent(
          { idempotencyKey: idem(), targetType: "post", targetId: postA, reason: "spam" },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        community.decideModeration(
          {
            idempotencyKey: idem(),
            targetType: "post",
            targetId: postA,
            action: "remove",
            reason: "x",
          },
          b,
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(community.communityOversightPost({ postId: postA }, { authData: B.dsl })),
    ).toBe("not_found");
    expect(await code(community.deletePost({ idempotencyKey: idem(), postId: postA }, b))).toBe(
      "not_found",
    );
  });

  it("a scope path of another academy is never an audience (client input is ignored)", async () => {
    expect(await code(post(B.owner, A.rootPath))).toBe("not_found");
    expect(
      await code(
        community.setFollow(
          { idempotencyKey: idem(), scopePath: A.u10.path, on: true },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(await code(post(B.owner, B.rootPath, { sharedPostId: postA }))).toBe(
      "failed_precondition",
    );
  });

  it("an athlete of another academy can't be tagged", async () => {
    expect(await code(post(B.owner, B.rootPath, { taggedAthleteIds: [A.adam] }))).toBe("not_found");
  });

  it("stream: B's connection is never told about A's post, comment or reaction", async () => {
    const { hub, inbox, connect } = setup();
    // B's owner holds the widest reach there is, and still hears nothing of A's academy.
    await connect(
      "b-owner",
      B.tenantId,
      B.owner.userID,
      viewerOf(B.owner.userID, { staffPaths: [B.rootPath] }),
    );
    for (const kind of ["post", "comment", "reaction"] as const)
      await hub.publish(A.tenantId, {
        kind,
        targetType: "post",
        targetId: postA,
        audiencePath: A.rootPath,
        authorUserId: A.owner.userID,
        taggedAthleteIds: [],
        at: new Date().toISOString(),
      });
    expect(inbox.get("b-owner")).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of TENANT_TABLES)
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const em = (await getOrm()).em.fork();
    await expect(em.find(PostRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(CommentRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
