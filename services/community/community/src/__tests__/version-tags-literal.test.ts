/**
 * ACA-683: an edited post's earlier version keeps its tagged athletes exactly as they were.
 *
 * Every writer checks a tag with `fromPublicId("athlete")` today, but nothing in the database
 * does, so this plants a stored tag holding `"`, `,`, `}`, `\` and a space straight into
 * `posts.tagged_athlete_ids` (bound element by element, no literal), edits the post through the
 * real endpoint, and reads `post_versions.tagged_athlete_ids` back under oversight. The quoted-but-
 * unescaped literal this replaced failed that insert with 22P02 (the post could no longer be
 * edited) or, for a tag closing its own quote, wrote an extra tag into the version record.
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { idem } from "../../../../platform/service-kit/testing";
import { getOrm } from "../database/orm";
import { communityWorld, post, type CommunityWorld } from "./test-world";

let W: CommunityWorld;

beforeAll(async () => {
  W = await communityWorld("cmlit");
});

describe("post_versions.tagged_athlete_ids (ACA-683)", () => {
  it('a stored tag holding " , } \\ and a space reaches the version record intact', async () => {
    const p = await post(W.coach, W.u10.path, { body: "Planted tags" });
    const postUuid = fromPublicId("communityPost", p.id);
    const planted = ['ath_a"b,c}d\\e f', 'ath_x","ath_forged', " "];
    const orm = await getOrm();
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(
        "UPDATE posts SET tagged_athlete_ids = ARRAY[?, ?, ?]::text[] WHERE id = ?::uuid",
        [...planted, postUuid],
      ),
    );

    // Untagging changes the tags, so the edit keeps the previous version (with the planted tags).
    const edited = await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, taggedAthleteIds: [] },
      { authData: W.coach },
    );
    expect(edited.state).toBe("published");

    const [kept] = await withTenant(orm, { tenantID: W.tenantId }, async (em) => {
      await em.execute("select set_config('app.community_oversight', 'on', true)");
      return em.execute<{ tags: string[]; n: number }[]>(
        `SELECT tagged_athlete_ids AS tags, cardinality(tagged_athlete_ids)::int AS n
           FROM post_versions WHERE post_id = ?::uuid`,
        [postUuid],
      );
    });
    expect(kept).toEqual({ tags: planted, n: 3 });
    const seen = await community.communityOversightPost({ postId: p.id }, { authData: W.dsl });
    expect(seen.versions).toMatchObject([{ body: "Planted tags", taggedAthletes: 3 }]);
  });
});
