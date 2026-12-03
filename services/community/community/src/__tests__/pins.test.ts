import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { code, dutyCoach } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { getOrm } from "../database/orm";
import { acceptRules, communityWorld, post, setSetting, type CommunityWorld } from "./test-world";

/*
 * Pinned and poster posts (ACA-881). A moderator of a space pins a published post on that node,
 * at most three at a time, until a date or until unpinned; the space's feed shows them apart, as
 * every member of the space may see them, and only inside the caller's reach. A poster post is a
 * staff post with a short headline: screened like the body, kept as a version on an edit.
 */

let W: CommunityWorld;
let u12Coach: AuthData;
const as = (authData: AuthData) => ({ authData });

const pin = (who: AuthData, postId: string, on = true, until?: string | null) =>
  community.setPostPin(
    { idempotencyKey: idem(), postId, on, ...(until !== undefined ? { until } : {}) },
    as(who),
  );
const space = (who: AuthData, scopePath: string) => community.communityFeed({ scopePath }, as(who));

/** End every pin on one node, so each test starts from none. */
async function clearPins(scopePath: string) {
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(
      "UPDATE posts SET pinned_at = NULL, pinned_until = NULL, pinned_by = NULL WHERE scope_path = ?",
      [scopePath],
    ),
  );
}

beforeAll(async () => {
  W = await communityWorld("cmpins");
  u12Coach = (await dutyCoach(W, "U12 Pin Coach", W.u12)).auth;
  await acceptRules(u12Coach);
});

describe("pinning", () => {
  it("a moderator pins a post: it shows above the space's feed, once, for every member", async () => {
    await clearPins(W.u10.path);
    const p = await post(W.headCoach, W.u10.path, { body: "Kit and meeting point" });
    const later = await post(W.headCoach, W.u10.path, { body: "Posted after" });
    const pinned = await pin(W.owner, p.id);
    expect(pinned).toMatchObject({ id: p.id, pinned: true, pinnedUntil: null, canPin: true });

    for (const who of [W.owner, W.headCoach, W.guardian, W.otherGuardian, W.teen]) {
      const page = await space(who, W.u10.path);
      expect(page.pinned.map((x) => x.id)).toEqual([p.id]);
      expect(page.items.map((x) => x.id)).not.toContain(p.id);
      expect(page.items.map((x) => x.id)).toContain(later.id);
    }
    // The home feed keeps it in place, marked as pinned.
    const home = await community.communityFeed({}, as(W.guardian));
    expect(home.pinned).toEqual([]);
    expect(home.items.find((x) => x.id === p.id)?.pinned).toBe(true);
    // A space above shows the post in its feed; pins belong to the post's own node.
    const branch = await space(W.owner, W.branch.path);
    expect(branch.pinned).toEqual([]);
    expect(branch.items.map((x) => x.id)).toContain(p.id);
  });

  it("only a moderator of the post's space pins or unpins", async () => {
    await clearPins(W.u10.path);
    const p = await post(W.headCoach, W.u10.path, { body: "Not for a coach to pin" });
    expect(p.canPin).toBe(false);
    for (const who of [W.headCoach, W.coach, W.guardian, W.teen])
      expect(await code(pin(who, p.id))).toBe("permission_denied");
    await pin(W.admin, p.id);
    expect(await code(pin(W.headCoach, p.id, false))).toBe("permission_denied");
    expect((await pin(W.owner, p.id, false)).pinned).toBe(false);
    expect((await space(W.guardian, W.u10.path)).pinned).toEqual([]);
  });

  it("allows at most three pins per space", async () => {
    await clearPins(W.u10.path);
    const posts = [];
    for (let i = 0; i < 4; i++)
      posts.push(await post(W.headCoach, W.u10.path, { body: `Notice ${i}` }));
    for (const p of posts.slice(0, 3)) await pin(W.owner, p.id);
    const fourth = posts[3];
    if (!fourth) throw new Error("four posts expected");
    expect(await code(pin(W.owner, fourth.id))).toBe("failed_precondition");
    // Pinning one of the three again is not a fourth; unpinning one makes room.
    const first = posts[0];
    if (!first) throw new Error("four posts expected");
    expect((await pin(W.owner, first.id)).pinned).toBe(true);
    await pin(W.owner, first.id, false);
    expect((await pin(W.owner, fourth.id)).pinned).toBe(true);
    const page = await space(W.guardian, W.u10.path);
    expect(page.pinned).toHaveLength(3);
    expect(page.pinned[0]?.id).toBe(fourth.id);
    const header = await community.communitySpace({ scopePath: W.u10.path }, as(W.owner));
    expect(header.pinnedCount).toBe(3);
  });

  it("another space's pins don't count, and stay in that space", async () => {
    await clearPins(W.u10.path);
    await clearPins(W.u12.path);
    const theirs = await post(u12Coach, W.u12.path, { body: "U12 notice" });
    await pin(W.owner, theirs.id);
    expect((await space(W.owner, W.u12.path)).pinned.map((x) => x.id)).toEqual([theirs.id]);
    expect((await space(W.owner, W.u10.path)).pinned).toEqual([]);
    // Outside the caller's reach, a space shows no pin and its post can't be pinned or seen.
    for (const who of [W.headCoach, W.guardian, W.teen]) {
      expect((await space(who, W.u12.path)).pinned).toEqual([]);
      expect(await code(pin(who, theirs.id))).toBe("not_found");
    }
  });

  it("an end date: in the future, at most 30 days, and gone once it passes", async () => {
    await clearPins(W.u10.path);
    const p = await post(W.headCoach, W.u10.path, { body: "Until Saturday" });
    const past = new Date(Date.now() - 60_000).toISOString();
    const far = new Date(Date.now() + 31 * 24 * 60 * 60_000).toISOString();
    expect(await code(pin(W.owner, p.id, true, past))).toBe("failed_precondition");
    expect(await code(pin(W.owner, p.id, true, far))).toBe("failed_precondition");
    expect(await code(pin(W.owner, p.id, true, "not a date"))).toBe("invalid_argument");
    const soon = new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString();
    const pinned = await pin(W.owner, p.id, true, soon);
    expect(pinned.pinnedUntil).toBe(soon);
    // The end passes: no longer pinned, back in the feed, and it no longer counts.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute("UPDATE posts SET pinned_until = now() - interval '1 minute' WHERE id = ?::uuid", [
        fromPublicId("communityPost", p.id),
      ]),
    );
    const page = await space(W.guardian, W.u10.path);
    expect(page.pinned).toEqual([]);
    expect(page.items.find((x) => x.id === p.id)?.pinned).toBe(false);
  });

  it("only a published post, not a story or a share; a removed post leaves the pins", async () => {
    await clearPins(W.u10.path);
    const original = await post(W.headCoach, W.u10.path, { body: "Original" });
    const share = await post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "" });
    expect(await code(pin(W.owner, share.id))).toBe("failed_precondition");
    await setSetting(W, "community.preModeration", true);
    const held = await post(W.headCoach, W.u10.path, { body: "Waiting" });
    await setSetting(W, "community.preModeration", false);
    expect(held.state).toBe("held");
    // A held post is shown to its author (and the moderation queue) only: nothing to pin.
    expect(await code(pin(W.owner, held.id))).toBe("not_found");
    expect(await code(pin(W.headCoach, held.id))).toBe("permission_denied");

    const gone = await post(W.headCoach, W.u10.path, { body: "To be deleted" });
    await pin(W.owner, gone.id);
    await community.deletePost({ idempotencyKey: idem(), postId: gone.id }, as(W.headCoach));
    expect((await space(W.owner, W.u10.path)).pinned.map((x) => x.id)).not.toContain(gone.id);
    const header = await community.communitySpace({ scopePath: W.u10.path }, as(W.owner));
    expect(header.pinnedCount).toBe(0);
  });

  it("a member who blocked the author doesn't see the pin", async () => {
    await clearPins(W.u10.path);
    const p = await post(W.coach, W.u10.path, { body: "From the assistant" });
    await pin(W.owner, p.id);
    await community.setBlock(
      { idempotencyKey: idem(), userId: W.coach.userID, on: true },
      as(W.otherGuardian),
    );
    expect((await space(W.otherGuardian, W.u10.path)).pinned).toEqual([]);
    expect((await space(W.guardian, W.u10.path)).pinned.map((x) => x.id)).toEqual([p.id]);
    await community.setBlock(
      { idempotencyKey: idem(), userId: W.coach.userID, on: false },
      as(W.otherGuardian),
    );
  });
});

describe("poster posts", () => {
  it("staff post a poster: the headline is shown and trimmed", async () => {
    const p = await post(W.headCoach, W.u10.path, {
      body: "First to training, last to leave.",
      posterTitle: "  Player of   the week ",
    });
    expect(p.posterTitle).toBe("Player of the week");
    const seen = await community.communityPost({ postId: p.id }, as(W.guardian));
    expect(seen.posterTitle).toBe("Player of the week");
    const plain = await post(W.headCoach, W.u10.path, { body: "No poster" });
    expect(plain.posterTitle).toBeNull();
  });

  it("is staff only, posts only, and short", async () => {
    await setSetting(W, "community.posting.guardians", true);
    expect(await code(post(W.guardian, W.u10.path, { body: "Hi", posterTitle: "Big news" }))).toBe(
      "invalid_argument",
    );
    await setSetting(W, "community.posting.guardians", false);
    expect(
      await code(post(W.headCoach, W.u10.path, { body: "Hi", posterTitle: "x".repeat(81) })),
    ).toBe("invalid_argument");
    const original = await post(W.headCoach, W.u10.path, { body: "Original" });
    expect(
      await code(
        post(W.headCoach, W.u10.path, { sharedPostId: original.id, body: "", posterTitle: "Hi" }),
      ),
    ).toBe("invalid_argument");
  });

  it("the headline is screened like the body: a blocked word holds the post", async () => {
    await setSetting(W, "community.blockedWords", "rubbishword");
    const p = await post(W.coach, W.u10.path, { body: "Fine words", posterTitle: "rubbishword" });
    await setSetting(W, "community.blockedWords", "");
    expect(p).toMatchObject({ state: "held", holdReason: "filter" });
  });

  it("an edit changes the headline and keeps what it said before", async () => {
    const p = await post(W.coach, W.u10.path, { body: "Match day", posterTitle: "Won 3-1" });
    const edited = await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, posterTitle: "Won 4-1" },
      as(W.coach),
    );
    expect(edited.posterTitle).toBe("Won 4-1");
    const cleared = await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, posterTitle: "" },
      as(W.coach),
    );
    expect(cleared.posterTitle).toBeNull();
    const seen = await community.communityOversightPost({ postId: p.id }, as(W.dsl));
    expect(seen.versions.map((v) => [v.body, v.posterTitle])).toEqual([
      ["Match day", "Won 3-1"],
      ["Match day", "Won 4-1"],
    ]);
  });
});
