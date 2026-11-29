import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { communityWorld, post, setSetting, type CommunityWorld } from "./test-world";

/*
 * The blocked list names each member (ACA-881): the name they last posted or commented under in
 * this academy, as every member of that audience already saw it (an under-18 shown as first name
 * and last initial). Only for the person who blocked them: nobody else's list, nobody else's name.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

const block = (who: AuthData, userId: string, on = true) =>
  community.setBlock({ idempotencyKey: idem(), userId, on }, as(who));

beforeAll(async () => {
  W = await communityWorld("cmblocks");
});

describe("blocked members' names", () => {
  it("shows the name the member was last shown under here", async () => {
    await post(W.coach, W.u10.path, { body: "Hello from the assistant" });
    const answer = await block(W.guardian, W.coach.userID);
    const row = answer.blocked.find((b) => b.userId === W.coach.userID);
    expect(row).toMatchObject({ name: "Lina Assist", kind: "staff" });
    const listed = await community.communityBlocks(as(W.guardian));
    expect(listed.blocked.find((b) => b.userId === W.coach.userID)?.name).toBe("Lina Assist");
  });

  it("a comment names the member too; the newest item wins", async () => {
    const p = await post(W.headCoach, W.u10.path, { body: "Comment below" });
    await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Thank you, coach" },
      as(W.otherGuardian),
    );
    const answer = await block(W.guardian, W.otherGuardian.userID);
    expect(answer.blocked.find((b) => b.userId === W.otherGuardian.userID)?.name).toBe(
      "Khalid Parent",
    );
  });

  it("an under-18 is named as shown: first name and last initial", async () => {
    await setSetting(W, "community.minorsMayComment", true);
    const p = await post(W.headCoach, W.u10.path, { body: "Comment, please" });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Great session" },
      as(W.teen),
    );
    await setSetting(W, "community.minorsMayComment", false);
    const answer = await block(W.guardian, W.teen.userID);
    const name = answer.blocked.find((b) => b.userId === W.teen.userID)?.name;
    // The comment's own author line: the masked name every member of the audience saw.
    expect(c.author.kind).toBe("athlete");
    expect(name).toBe(c.author.name);
  });

  it("a member who never posted or commented here has no name", async () => {
    const answer = await block(W.headCoach, W.admin.userID);
    expect(answer.blocked.find((b) => b.userId === W.admin.userID)).toMatchObject({
      name: null,
      kind: null,
    });
  });

  it("each list is the caller's own", async () => {
    const theirs = await community.communityBlocks(as(W.otherGuardian));
    expect(theirs.blocked.map((b) => b.userId)).not.toContain(W.coach.userID);
    await block(W.guardian, W.coach.userID, false);
    const mine = await community.communityBlocks(as(W.guardian));
    expect(mine.blocked.map((b) => b.userId)).not.toContain(W.coach.userID);
  });
});
