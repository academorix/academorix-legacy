import { newPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../../../lib/testing";
import { FollowRow } from "../../../database/entities/entities";
import { followersOf } from "../services/notify";
import { getOrm } from "../../../database/orm";
import { communityWorld, setFacts, type CommunityWorld } from "../../../__tests__/test-world";

/*
 * G-1: an athlete's own login reaches nothing before 13. A login copied here while an academy
 * allowed 8 (`athlete_facts.selfUserId`) is no follower to tell about a team post until the
 * athlete's own date of birth says 13.
 */

let W: CommunityWorld;

beforeAll(async () => {
  W = await communityWorld("ownage");
});

describe("own login under 13 (community)", () => {
  it("a team post notifies a follower's login at 13, never one under 13", async () => {
    const login = (name: string) =>
      authAs({ tenantID: W.tenantId, grants: [grant("athlete", W.rootPath)], name });
    const young = login("Young");
    const older = login("Older");
    await setFacts(W, W.u10.athletes[2]!, {
      age: 11,
      selfUserId: young.userID,
      firstName: "Young",
    });
    await setFacts(W, W.u10.athletes[3]!, {
      age: 13,
      selfUserId: older.userID,
      firstName: "Older",
    });
    const author = newPublicId("user");
    const notified = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      for (const u of [young.userID, older.userID])
        em.create(FollowRow, {
          id: randomUUID() as never,
          tenantId: W.tenantId as never,
          userId: u as never,
          scopePath: W.u10.path,
          at: new Date(),
        });
      await em.flush();
      return followersOf(em, W.u10.path, author, W.tenantId);
    });
    expect(notified).toContain(older.userID);
    expect(notified).not.toContain(young.userID);
  });
});
