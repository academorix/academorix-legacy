import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { code } from "../../care/safety/test-world";
import { communityWorld, feedIds, post, setFacts, type CommunityWorld } from "./test-world";

/*
 * Photo consent from `people.athlete-updated` (one guardian refusing wins — people publishes the
 * effective answer): an athlete this service has never heard of has no consent, an archived
 * athlete has none, an out-of-order older message changes nothing, and a share is gated like the
 * original.
 */

let W: CommunityWorld;
const as = (authData: CommunityWorld["owner"]) => ({ authData });

beforeAll(async () => {
  W = await communityWorld("cmconsent");
});

describe("photo consent", () => {
  it("an athlete with no facts on file can't be tagged", async () => {
    const unknown = W.u10.athletes[3]!;
    expect(await code(post(W.headCoach, W.u10.path, { taggedAthleteIds: [unknown] }))).toBe(
      "not_found",
    );
  });

  it("an archived athlete has no consent", async () => {
    const id = W.u10.athletes[2]!;
    await setFacts(W, id, { photoConsent: true, status: "archived", firstName: "Kid2" });
    await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [id] })).rejects.toThrow(
      /no photo consent/,
    );
  });

  it("withdrawal holds every post and share tagging the athlete, and tells no one else's names", async () => {
    const original = await post(W.owner, W.rootPath, { taggedAthleteIds: [W.adam], body: "News" });
    const share = await post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" });
    const other = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.kid1] });
    const r = await setFacts(W, W.adam, { photoConsent: false });
    expect(r.held).toBe(2);
    const seen = await feedIds(W.otherGuardian);
    expect(seen).not.toContain(original.id);
    expect(seen).not.toContain(share.id);
    expect(seen).toContain(other.id);
    // A new share of the held original is refused.
    expect(await code(post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" }))).toBe(
      "failed_precondition",
    );
    // The poster is told through the queue-independent path: the post is theirs, held, with the reason.
    const mine = await community.communityPost({ postId: original.id }, as(W.owner));
    expect(mine.holdReason).toBe("consent_withdrawn");
  });
});
