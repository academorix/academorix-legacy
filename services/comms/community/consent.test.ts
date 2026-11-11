import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, safety } from "~encore/clients";

import { idem } from "../../lib/testing";
import { PostRow } from "./entities";
import { getOrm } from "./orm";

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

/*
 * PR 874 review, finding 1: the Consent Centre is a source of truth too. A guardian switching
 * Photo or Video off in the Consent Centre (`safety.setConsent`) reaches the community through
 * the real `safety.consent-changed` event; the strictest answer wins.
 */
describe("the Consent Centre (safety.setConsent → safety.consent-changed)", () => {
  const stateOf = async (id: string) =>
    (
      await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.findOneOrFail(PostRow, { id: id as never }),
      )
    ).state;
  const setCentre = (
    g: CommunityWorld["owner"],
    athleteId: string,
    kind: string,
    granted: boolean,
  ) => safety.setConsent({ idempotencyKey: idem(), athleteId, kind, granted }, as(g));
  const clip = async (taggedAthleteIds: string[]) => {
    const up = await community.requestClipUpload({ idempotencyKey: idem() }, as(W.headCoach));
    return community.createPost(
      {
        idempotencyKey: idem(),
        scopePath: W.u10.path,
        body: "Clip",
        clipAssetRef: up.assetRef,
        taggedAthleteIds,
      },
      as(W.headCoach),
    );
  };

  it("Photo off holds every post tagging the child, and tagging is refused until it is back on", async () => {
    await setFacts(W, W.adam, { photoConsent: true });
    const p = await post(W.headCoach, W.u10.path, {
      taggedAthleteIds: [W.adam],
      body: "Photo day",
    });
    await setCentre(W.guardian, W.adam, "photo", false);
    await vi.waitFor(async () => expect(await stateOf(p.id)).toBe("held"), { timeout: 8000 });
    await expect(post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam] })).rejects.toThrow(
      /no photo consent/,
    );
    await setCentre(W.guardian, W.adam, "photo", true);
    await vi.waitFor(
      async () =>
        expect((await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.adam] })).state).toBe(
          "published",
        ),
      { timeout: 8000 },
    );
    // A held post is not republished by itself: its author edits it or a moderator decides.
    expect(await stateOf(p.id)).toBe("held");
  });

  it("Video off holds clips tagging the child but not photo posts, and blocks new clips", async () => {
    const photo = await post(W.headCoach, W.u10.path, { taggedAthleteIds: [W.kid1], body: "Team" });
    const video = await clip([W.kid1]);
    expect(video.state).toBe("published");
    const before = (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
      .athletesWithoutConsent;
    await setCentre(W.otherGuardian, W.kid1, "video", false);
    await vi.waitFor(async () => expect(await stateOf(video.id)).toBe("held"), { timeout: 8000 });
    expect(await stateOf(photo.id)).toBe("published");
    await expect(clip([W.kid1])).rejects.toThrow(/no video consent/);
    // Live is video: the go-live count now includes the child.
    const after = (await community.livePreflight({ scopePath: W.u10.path }, as(W.headCoach)))
      .athletesWithoutConsent;
    expect(after).toBe(before + 1);
    await setCentre(W.otherGuardian, W.kid1, "video", true);
  });
});
