/**
 * @file member-feeds-end.test.ts
 * @description ACA-2769 e1v: a calendar feed link is fetched with no sign-in, so the membership
 * check never runs on it. When a person's access to the academy ends, identity's removal calls
 * `endMemberFeeds`, and every link they made there stops at once: the public `.ics` answers as for
 * a revoked link, another member's link keeps working, and a second call changes nothing.
 * Runtime: Encore test (scheduling, real handlers and RLS).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { idem } from "../../../../../../platform/service-kit/testing";
import { FEED_GONE, limitedFeedIcs, renderFeedIcs } from "../actions/feeds.action";
import { gate } from "../functions/gate.function";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

const scheduleGate = (tenantId: string) => gate.requireModuleForAcademy("schedule", tenantId);

/** The public endpoint's own path: the rate limits, then the gated render. */
const fetchFeed = (feedId: string, file: string) =>
  limitedFeedIcs(feedId, file, "203.0.113.9", (id, name) => renderFeedIcs(id, name, scheduleGate));

/** A family feed link made by `who`: its id and the file name its URL ends in. */
async function familyFeed(who: AuthData) {
  const as = { authData: who };
  const option = (await scheduling.calendarFeeds(as)).options.find(
    (o) => o.owner.kind === "family",
  );
  if (!option) throw new Error("the guardian has no family feed to subscribe to");
  const created = await scheduling.createCalendarFeed(
    { idempotencyKey: idem(), owner: option.owner },
    as,
  );
  return { feedId: created.feed.id, file: created.url.split("/").at(-1) ?? "" };
}

describe("ending a member's access revokes their calendar feed links (ACA-2769 e1v)", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("feedend");
    await oneOff(w, 2, "17:00");
  });

  it("stops the person's links at once, leaves another member's, and repeats as a no-op", async () => {
    const theirs = await familyFeed(w.guardian);
    const other = await familyFeed(w.otherGuardian);
    expect(await fetchFeed(theirs.feedId, theirs.file)).toContain("BEGIN:VCALENDAR");

    const out = await scheduling.endMemberFeeds(
      { subjectUserId: w.guardian.userID },
      { authData: w.owner },
    );
    expect(out).toEqual({ feedsRevoked: 1 });

    expect(await fetchFeed(theirs.feedId, theirs.file)).toBe(FEED_GONE);
    expect(await fetchFeed(other.feedId, other.file)).toContain("BEGIN:VCALENDAR");
    const listed = await scheduling.calendarFeeds({ authData: w.guardian });
    expect(listed.feeds.find((f) => f.id === theirs.feedId)?.active).toBe(false);

    expect(
      await scheduling.endMemberFeeds({ subjectUserId: w.guardian.userID }, { authData: w.owner }),
    ).toEqual({ feedsRevoked: 0 });
  });

  it("refuses an id that is not a user's", async () => {
    await expect(
      scheduling.endMemberFeeds({ subjectUserId: "ath_nope" }, { authData: w.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
