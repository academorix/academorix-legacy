import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../../../../../../care/safety/test-world";
import type { AuthData } from "../../../../../../../lib/auth-data";
import { idem } from "../../../../../../../lib/testing";
import { PostRow } from "../../models/entities.model";
import { getOrm } from "../../../../../orm";
import {
  communityWorld,
  feedIds,
  post,
  setFacts,
  setSetting,
  type CommunityWorld,
} from "../../../../contracts/testing/test-world";

/*
 * PR 874 review, findings 4, 5 and part of 7: what an author can change after posting. Evidence
 * is never rewritten, the previous version is kept, an edit by a held-class author waits again,
 * untagging never republishes media, and a post's "a minor is involved" mark is never lowered.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

const edit = (
  who: AuthData,
  postId: string,
  over: { body?: string; taggedAthleteIds?: string[] },
) => community.updatePost({ idempotencyKey: idem(), postId, ...over }, as(who));

const row = async (id: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOneOrFail(PostRow, { id: id as never }),
  );

beforeAll(async () => {
  W = await communityWorld("cmedit");
});

describe("editing a post", () => {
  it("an under-18's edit of an approved post waits for a moderator again, and the old text is kept", async () => {
    await setSetting(W, "community.posting.athletes", true);
    const p = await post(W.teen, W.u10.path, { body: "My goal today" });
    await community.decideModeration(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, action: "approve" },
      as(W.owner),
    );
    expect(await feedIds(W.guardian)).toContain(p.id);
    const edited = await edit(W.teen, p.id, { body: "Something else entirely" });
    expect(edited).toMatchObject({ state: "held", holdReason: "minor_author" });
    expect(await feedIds(W.guardian)).not.toContain(p.id);
    const seen = await community.communityOversightPost({ postId: p.id }, as(W.dsl));
    expect(seen.versions).toHaveLength(1);
    expect(seen.versions[0]).toMatchObject({ body: "My goal today", state: "published" });
    await setSetting(W, "community.posting.athletes", false);
  });

  it("a staff edit stays published and keeps the previous version", async () => {
    const p = await post(W.coach, W.u10.path, { body: "First" });
    expect((await edit(W.coach, p.id, { body: "Second" })).state).toBe("published");
    // Changing nothing but the comments switch keeps no version.
    await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, commentsOff: true },
      as(W.coach),
    );
    const seen = await community.communityOversightPost({ postId: p.id }, as(W.dsl));
    expect(seen.versions.map((v) => v.body)).toEqual(["First"]);
    expect(seen.versions[0]?.taggedAthletes).toBe(0);
  });

  it("the database itself refuses a read of an earlier version outside oversight (S4)", async () => {
    const p = await post(W.coach, W.u10.path, {
      body: "Before",
      taggedAthleteIds: [W.adam],
    });
    await edit(W.coach, p.id, { body: "After" });
    const count = async (oversight: boolean) =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
        if (oversight) await em.execute("select set_config('app.community_oversight', 'on', true)");
        const [r] = await em.execute<{ n: number }[]>(
          "SELECT count(*)::int AS n FROM post_versions WHERE post_id = ?::uuid",
          [fromPublicId("communityPost", p.id)],
        );
        return r!.n;
      });
    expect(await count(false)).toBe(0);
    expect(await count(true)).toBe(1);
    const seen = await community.communityOversightPost({ postId: p.id }, as(W.dsl));
    expect(seen.versions).toMatchObject([{ body: "Before", taggedAthletes: 1 }]);
  });

  it("a post under an open report, held for child safety or escalated can't be edited", async () => {
    const reported = await post(W.coach, W.u10.path, { body: "Reported" });
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: reported.id, reason: "spam" },
      as(W.guardian),
    );
    expect(await code(edit(W.coach, reported.id, { body: "Cleaned up" }))).toBe(
      "failed_precondition",
    );

    const safety = await post(W.coach, W.u10.path, { body: "Safety" });
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: safety.id, reason: "child_safety" },
      as(W.guardian),
    );
    expect(await code(edit(W.coach, safety.id, { body: "Cleaned up" }))).toBe(
      "failed_precondition",
    );

    const escalated = await post(W.coach, W.u10.path, { body: "Escalated" });
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: escalated.id,
        action: "escalate",
        reason: "Second look",
      },
      as(W.admin),
    );
    // Even after the lead puts it back, it stays as it was reviewed.
    await community.decideModeration(
      { idempotencyKey: idem(), targetType: "post", targetId: escalated.id, action: "approve" },
      as(W.dsl),
    );
    expect(await code(edit(W.coach, escalated.id, { body: "Cleaned up" }))).toBe(
      "failed_precondition",
    );
    expect((await row(escalated.id)).body).toBe("Escalated");
  });

  it("untagging the child never republishes media held for withdrawn consent", async () => {
    const up = await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach));
    const p = await community.createPost(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        body: "Clip",
        clipAssetRef: up.assetRef,
        taggedAthleteIds: [W.adam],
      },
      as(W.headCoach),
    );
    expect(p.state).toBe("published");
    await setFacts(W, W.adam, { photoConsent: false });
    expect((await row(p.id)).holdReason).toBe("consent_withdrawn");
    expect(await code(edit(W.headCoach, p.id, { taggedAthleteIds: [] }))).toBe(
      "failed_precondition",
    );
    await expect(edit(W.headCoach, p.id, { taggedAthleteIds: [] })).rejects.toThrow(
      /delete the post/,
    );
    expect(await row(p.id)).toMatchObject({ state: "held", taggedAthleteIds: [W.adam] });
    // A moderator can't put it back without consent either.
    expect(
      await code(
        community.decideModeration(
          { idempotencyKey: idem(), targetType: "post", targetId: p.id, action: "approve" },
          as(W.owner),
        ),
      ),
    ).toBe("failed_precondition");
    // The author can still delete it.
    await community.deletePost({ idempotencyKey: idem(), postId: p.id }, as(W.headCoach));
    await setFacts(W, W.adam, { photoConsent: true });
  });

  it("untagging a minor never lowers the post's retention class", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Well played", taggedAthleteIds: [W.kid1] });
    expect((await row(p.id)).involvesMinor).toBe(true);
    await edit(W.coach, p.id, { taggedAthleteIds: [] });
    expect((await row(p.id)).involvesMinor).toBe(true);
  });
});
