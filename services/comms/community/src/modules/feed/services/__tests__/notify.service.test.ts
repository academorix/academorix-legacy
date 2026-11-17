import { beforeAll, describe, expect, it, vi } from "vitest";
import { community, iam, people } from "~encore/clients";

import type { AuthData } from "../../../../../../../lib/auth-data";
import { idem } from "../../../../../../../lib/testing";
import * as notify from "../../../../../notify";
import {
  communityWorld,
  post,
  type CommunityWorld,
} from "../../../../contracts/testing/test-world";

/*
 * Review 2026-11-12, M5: a follow is checked again when a notice goes out. A guardian whose link
 * was suspended since they followed the team (a custody dispute) must not be told "a live stream
 * has started" or "a new post" for the child's team; nor must staff whose access was revoked.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

beforeAll(async () => {
  W = await communityWorld("cmfollow");
  for (const who of [W.guardian, W.owner])
    await community.setFollow({ idempotencyKey: idem(), scopePath: W.u10.path, on: true }, as(who));
});

/** Who was told about the next thing `run` publishes. */
async function toldAbout(kind: string, run: () => Promise<unknown>): Promise<string[]> {
  const sent = vi.spyOn(notify, "sendNotices");
  try {
    await run();
    return sent.mock.calls
      .flatMap(([n]) => n)
      .filter((n) => n.kind === kind)
      .flatMap((n) => [...n.recipientUserIds]);
  } finally {
    sent.mockRestore();
  }
}

describe("M5: followers are checked when the notice is sent", () => {
  it("a guardian with a child in the team is told about a new post", async () => {
    const told = await toldAbout("post_published", () =>
      post(W.coach, W.u10.path, { body: "For the followers" }),
    );
    expect(told).toContain(W.guardian.userID);
  });

  it("a guardian whose link was suspended since is not told, for a post or a live stream", async () => {
    // people owns the link's status: it now holds this guardian's links as suspended.
    const real = people.guardianChildrenInternal.bind(people);
    const suspended = vi
      .spyOn(people, "guardianChildrenInternal")
      .mockImplementation(async (req, opts) =>
        req.inactive
          ? {
              links: W.u10.athletes.map((athleteId) => ({
                userId: W.guardian.userID,
                athleteId,
                enrolledOn: null,
                active: false,
              })),
            }
          : real(req, opts as never),
      );
    try {
      const posts = await toldAbout("post_published", () =>
        post(W.coach, W.u10.path, { body: "After the suspension" }),
      );
      expect(posts).not.toContain(W.guardian.userID);
      const lives = await toldAbout("live_started", () =>
        community.startLiveSession(
          {
            idempotencyKey: idem(),
            scopePath: W.u10.path,
            title: "Match after the suspension",
            cameraExcludesConfirmed: true,
          },
          as(W.headCoach),
        ),
      );
      expect(lives).not.toContain(W.guardian.userID);
    } finally {
      suspended.mockRestore();
    }
    // The follow itself is untouched: with the link active again they hear the next one.
    const again = await toldAbout("post_published", () =>
      post(W.coach, W.u10.path, { body: "Link active again" }),
    );
    expect(again).toContain(W.guardian.userID);
  });

  it("a staff follower is told only while iam still holds a grant for them", async () => {
    // The test world's grants are not stored in IAM: as IAM answers it, nobody is staff now.
    const none = await toldAbout("post_published", () =>
      post(W.coach, W.u10.path, { body: "Nobody on staff" }),
    );
    expect(none).not.toContain(W.owner.userID);
    const holders = vi
      .spyOn(iam, "permissionHolders")
      .mockResolvedValue({ holders: [{ userId: W.owner.userID, role: "owner" }] });
    try {
      const told = await toldAbout("post_published", () =>
        post(W.coach, W.u10.path, { body: "The owner still has access" }),
      );
      expect(told).toContain(W.owner.userID);
    } finally {
      holders.mockRestore();
    }
  });

  it("when the family lookup fails, no family follower is told (never the other way)", async () => {
    const down = vi
      .spyOn(people, "guardianChildrenInternal")
      .mockRejectedValue(new Error("people is down"));
    try {
      const told = await toldAbout("post_published", () =>
        post(W.coach, W.u10.path, { body: "People is down" }),
      );
      expect(told).not.toContain(W.guardian.userID);
    } finally {
      down.mockRestore();
    }
  });
});
