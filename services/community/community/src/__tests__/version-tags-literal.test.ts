/**
 * ACA-683 / ACA-3001: an edited post's earlier version keeps its tagged athletes exactly as they
 * were, and the database itself refuses a stored tag that is not a public athlete id.
 *
 * Every writer checks a tag with `fromPublicId("athlete")`, and since ACA-3001 the
 * `posts_tagged_athlete_ids_public` CHECK holds the same rule in the database, so a tag holding
 * `"`, `,`, `}`, `\` or a space can no longer be planted in `posts.tagged_athlete_ids`. The first
 * case proves that refusal; the second plants well-formed ids straight into the column (bound
 * element by element, no literal, past the reach check), edits the post through the real endpoint,
 * and reads `post_versions.tagged_athlete_ids` back under oversight. The escaping itself is covered
 * by the pure `pg-array-literal.test.ts`.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { idem } from "../../../../platform/service-kit/testing";
import { getOrm } from "../database/orm";
import { communityWorld, post, type CommunityWorld } from "./test-world";

let W: CommunityWorld;

beforeAll(async () => {
  W = await communityWorld("cmlit");
});

/** Plant `tags` straight into a post's tagged_athlete_ids, bound element by element. */
async function plant(postUuid: string, tags: readonly string[]): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: W.tenantId }, (em) =>
    em.execute(
      `UPDATE posts SET tagged_athlete_ids = ARRAY[${tags.map(() => "?").join(", ")}]::text[]
        WHERE id = ?::uuid`,
      [...tags, postUuid],
    ),
  );
}

describe("posts.tagged_athlete_ids (ACA-683, ACA-3001)", () => {
  it('the database refuses a stored tag holding " , } \\ or a space', async () => {
    const p = await post(W.coach, W.u10.path, { body: "Refused tags" });
    const postUuid = fromPublicId("communityPost", p.id);
    for (const bad of ['ath_a"b,c}d\\e f', 'ath_x","ath_forged', " ", "ath_short"]) {
      await expect(plant(postUuid, [bad])).rejects.toThrow(/posts_tagged_athlete_ids_public/);
    }
  });

  it("well-formed stored tags reach the version record intact", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Planted tags" });
    const postUuid = fromPublicId("communityPost", p.id);
    const planted = [newPublicId("athlete"), newPublicId("athlete"), newPublicId("athlete")];
    await plant(postUuid, planted);

    // Untagging changes the tags, so the edit keeps the previous version (with the planted tags).
    const edited = await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, taggedAthleteIds: [] },
      { authData: W.coach },
    );
    expect(edited.state).toBe("published");

    const orm = await getOrm();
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
