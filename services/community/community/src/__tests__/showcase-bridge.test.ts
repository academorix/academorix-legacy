import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { idem } from "../../../../platform/service-kit/testing";
import { communityWorld, post, type CommunityWorld } from "./test-world";

/*
 * What Showcase asks community about the posts made from its outputs (spec 059 requirements 6.3
 * and 6.6, spec 055 CD-19): which still stand, and which are under review now, removed or not. A
 * report, a child-safety hold or an open escalation is a review until the safeguarding lead (or a
 * moderator, for a plain report) closes it. Each answer reads at most 500 ids, so Showcase asks
 * in chunks; another academy's posts are never answered.
 */

let A: CommunityWorld;
let B: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

const standing = async (who: AuthData, postIds: string[]) =>
  (await community.showcasePostsStanding({ postIds }, as(who))).postIds;
const underReview = async (who: AuthData, postIds: string[]) =>
  (await community.showcasePostsUnderReview({ postIds }, as(who))).postIds;

beforeAll(async () => {
  A = await communityWorld("cmshowa");
  B = await communityWorld("cmshowb");
});

describe("showcase posts under review", () => {
  it("a child-safety report holds the post: under review, not standing, until the lead clears it", async () => {
    const p = await post(A.coach, A.u10.path, { taggedAthleteIds: [A.adam] });
    expect(await standing(A.owner, [p.id])).toEqual([p.id]);
    expect(await underReview(A.owner, [p.id])).toEqual([]);
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "child_safety" },
      as(A.guardian),
    );
    expect(await underReview(A.owner, [p.id])).toEqual([p.id]);
    expect(await standing(A.owner, [p.id])).toEqual([]);
    await community.decideModeration(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, action: "approve", reason: "" },
      as(A.dsl),
    );
    expect(await underReview(A.owner, [p.id])).toEqual([]);
    expect(await standing(A.owner, [p.id])).toEqual([p.id]);
  });

  it("an escalation is a review until the safeguarding lead closes it", async () => {
    const p = await post(A.coach, A.u10.path, { body: "Escalate me" });
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: p.id,
        action: "escalate",
        reason: "Looks wrong",
      },
      as(A.admin),
    );
    expect(await underReview(A.owner, [p.id])).toEqual([p.id]);
    await community.decideModeration(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, action: "approve", reason: "" },
      as(A.dsl),
    );
    expect(await underReview(A.owner, [p.id])).toEqual([]);
  });

  it("answers for ids it does not know or another academy's posts with nothing", async () => {
    const p = await post(A.coach, A.u10.path, { taggedAthleteIds: [A.adam] });
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "child_safety" },
      as(A.guardian),
    );
    expect(await underReview(B.owner, [p.id])).toEqual([]);
    expect(await underReview(A.owner, [newPublicId("communityPost"), "not-an-id"])).toEqual([]);
    expect(await underReview(A.owner, [])).toEqual([]);
  });

  it("reads at most 500 ids a call: an id past the cap is not answered (so Showcase asks in chunks)", async () => {
    const p = await post(A.coach, A.u10.path, { taggedAthleteIds: [A.adam] });
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, reason: "child_safety" },
      as(A.guardian),
    );
    const filler = Array.from({ length: 500 }, () => newPublicId("communityPost"));
    expect(await underReview(A.owner, [...filler, p.id])).toEqual([]);
    expect(await underReview(A.owner, [p.id])).toEqual([p.id]);
  });
});
