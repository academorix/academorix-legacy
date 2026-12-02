import { beforeAll, describe, expect, it } from "vitest";
import { community, files } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import { idem } from "#lib/testing";
import { CommentRow, PostRow, TENANT_TABLES } from "../database/entities/entities";
import { getOrm } from "../database/orm";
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

  it("spaces and pins (ACA-881): B can't list, open, read or pin A's spaces or posts", async () => {
    await community.setPostPin(
      { idempotencyKey: idem(), postId: postA, on: true },
      { authData: A.owner },
    );
    const b = { authData: B.owner };
    const listed = (await community.communitySpaces(b)).spaces.map((s) => s.scopePath);
    for (const p of [A.rootPath, A.branch.path, A.u10.path]) expect(listed).not.toContain(p);
    expect(await code(community.communitySpace({ scopePath: A.rootPath }, b))).toBe("not_found");
    const feed = await community.communityFeed({ scopePath: A.rootPath }, b);
    expect(feed.items.map((p) => p.id)).not.toContain(postA);
    expect(feed.pinned.map((p) => p.id)).not.toContain(postA);
    expect(
      await code(community.setPostPin({ idempotencyKey: idem(), postId: postA, on: false }, b)),
    ).toBe("not_found");
    const still = await community.communityPost({ postId: postA }, { authData: A.guardian });
    expect(still.pinned).toBe(true);
  });

  it("an athlete of another academy can't be tagged", async () => {
    expect(await code(post(B.owner, B.rootPath, { taggedAthleteIds: [A.adam] }))).toBe("not_found");
  });

  /* Review 2026-11-12, S3: one case per endpoint that was not covered. */
  it("updatePost: B can't edit A's post", async () => {
    expect(
      await code(
        community.updatePost(
          { idempotencyKey: idem(), postId: postA, body: "Edited from B" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    const still = await community.communityPost({ postId: postA }, { authData: A.owner });
    expect(still.body).toBe("A only");
  });

  it("deleteComment: B can't delete A's comment", async () => {
    expect(
      await code(
        community.deleteComment(
          { idempotencyKey: idem(), commentId: commentA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    const kept = await community.communityComments(
      { targetType: "post", targetId: postA },
      { authData: A.owner },
    );
    expect(kept.comments.map((c) => c.id)).toContain(commentA);
  });

  it("setReaction on a post: B can't react to A's post", async () => {
    expect(
      await code(
        community.setReaction(
          { idempotencyKey: idem(), targetType: "post", targetId: postA, emoji: "👏" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    const seen = await community.communityPost({ postId: postA }, { authData: A.owner });
    expect(seen.reactions).toEqual([]);
  });

  it("viewStory: B can't mark A's story seen", async () => {
    const up = await community.requestClipUpload({ idempotencyKey: idem() }, { authData: A.owner });
    const story = await post(A.owner, A.rootPath, {
      kind: "story",
      body: "",
      clipAssetRef: up.assetRef,
      noAthletesConfirmed: true,
    });
    expect(await code(community.viewStory({ postId: story.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
  });

  it("communityTaggable: B gets nobody for an audience of A", async () => {
    // The same answer as for a path that doesn't exist: nothing about A is told.
    expect(
      await code(community.communityTaggable({ scopePath: A.u10.path }, { authData: B.owner })),
    ).toBe("permission_denied");
    expect(
      await code(community.communityTaggable({ scopePath: "no.such.path" }, { authData: B.owner })),
    ).toBe("permission_denied");
    const own = await community.communityTaggable({ scopePath: B.u10.path }, { authData: B.owner });
    expect(own.athletes.map((x) => x.athleteId)).not.toContain(A.adam);
  });

  it("photos: a file uploaded in A can't be put on a post in B", async () => {
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "community_media",
        name: "a.png",
        mime: "image/png",
        sizeBytes: 4,
      },
      { authData: A.owner },
    );
    expect(
      await code(post(B.owner, B.rootPath, { fileIds: [up.file.id], noAthletesConfirmed: true })),
    ).toBe("not_found");
  });

  describe("live", () => {
    let liveA = "";
    beforeAll(async () => {
      liveA = (
        await community.startLiveSession(
          {
            idempotencyKey: idem(),
            scopePath: A.u10.path,
            title: "A's match",
            cameraExcludesConfirmed: true,
          },
          { authData: A.headCoach },
        )
      ).id;
    });

    it("liveSessions: B's list holds none of A's sessions", async () => {
      for (const authData of [B.owner, B.headCoach, B.guardian]) {
        const list = await community.liveSessions({ authData });
        expect(list.sessions.map((x) => x.id)).not.toContain(liveA);
      }
    });

    it("liveSession: B on A's session is not_found (no playback token)", async () => {
      expect(await code(community.liveSession({ liveId: liveA }, { authData: B.owner }))).toBe(
        "not_found",
      );
      expect(await code(community.liveSession({ liveId: liveA }, { authData: B.dsl }))).toBe(
        "not_found",
      );
    });

    it("livePreflight and startLiveSession: an audience of A is never B's", async () => {
      expect(
        await code(community.livePreflight({ scopePath: A.u10.path }, { authData: B.owner })),
      ).toBe("not_found");
      expect(
        await code(
          community.startLiveSession(
            {
              idempotencyKey: idem(),
              scopePath: A.u10.path,
              title: "From B",
              cameraExcludesConfirmed: true,
            },
            { authData: B.owner },
          ),
        ),
      ).toBe("not_found");
    });

    it("endLiveSession: B can't end A's stream, and it is still live", async () => {
      expect(
        await code(
          community.endLiveSession(
            { idempotencyKey: idem(), liveId: liveA },
            { authData: B.owner },
          ),
        ),
      ).toBe("not_found");
      const seen = await community.liveSession({ liveId: liveA }, { authData: A.headCoach });
      expect(seen.state).toBe("live");
    });

    it("comments, reactions and reports on A's stream are not_found for B", async () => {
      const b = { authData: B.owner };
      expect(
        await code(community.communityComments({ targetType: "live", targetId: liveA }, b)),
      ).toBe("not_found");
      expect(
        await code(
          community.addComment(
            { idempotencyKey: idem(), targetType: "live", targetId: liveA, body: "x" },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          community.setReaction(
            { idempotencyKey: idem(), targetType: "live", targetId: liveA, emoji: "👏" },
            b,
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          community.reportContent(
            {
              idempotencyKey: idem(),
              targetType: "live",
              targetId: liveA,
              reason: "child_safety",
            },
            { authData: B.guardian },
          ),
        ),
      ).toBe("not_found");
    });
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
