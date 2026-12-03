/**
 * ACA-3163 (CTO ruling 3 Dec 2026, FIG-88): community video retention matches the signed words.
 *
 * The owner-signed text promises clips "deleted within 30 days", replays kept "30 days at most" and
 * evidence "deleted 30 days after the review closes". The purge runs hourly and may be up to an
 * hour late, so deletion is due at 29 days: kept at 28 days 23 hours, deleted at 29 days, never
 * past 30 even with the job's lag. A safety-review / open-report hold still keeps the item (child
 * safety first): its 29 days only start once the review closes.
 */
import { describe, expect, it } from "vitest";

import {
  COMMUNITY_LIMITS,
  COMMUNITY_MEDIA_DELETE_DAYS,
  COMMUNITY_PURGE_MAX_LAG_HOURS,
  COMMUNITY_VIDEO_SIGNED_MAX_DAYS,
  communityMediaDeleteCutoff,
  communityMediaDue,
  communityReplayDue,
  communityReplayUntil,
  communityRetention,
} from "../rules";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = new Date("2026-12-03T10:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

/**
 * The boundary as three answers: due at 28d23h (must be false: kept), due at 29d (must be true:
 * deleted), and due + the job's lag inside the signed 30 days (must be true: never past 30).
 */
function boundary(due: (now: Date) => boolean): readonly boolean[] {
  return [
    due(at(28 * DAY + 23 * HOUR)),
    due(at(29 * DAY)),
    29 * DAY + COMMUNITY_PURGE_MAX_LAG_HOURS * HOUR <= COMMUNITY_VIDEO_SIGNED_MAX_DAYS * DAY,
  ];
}

/** Kept at 28d23h, deleted at 29d, never past 30d. */
const KEPT_DELETED_NEVER_PAST_30 = [false, true, true];

const live = (over: Partial<Parameters<typeof communityReplayDue>[0]> = {}) => ({
  noReplay: false,
  replayUntil: null,
  endedAt: T0,
  reviewHold: false,
  reviewClosedAt: null,
  ...over,
});

describe("community video deletion runs at 29 days, inside the signed 30", () => {
  it("the numbers: due at 29, the job at most an hour late, the signed limit 30", () => {
    expect(COMMUNITY_MEDIA_DELETE_DAYS).toBe(29);
    expect(COMMUNITY_LIMITS.removedMediaDays).toBe(29);
    expect(COMMUNITY_VIDEO_SIGNED_MAX_DAYS).toBe(30);
    expect(COMMUNITY_PURGE_MAX_LAG_HOURS).toBe(1);
  });

  it("a removed (or consent-held) clip: kept at 28d23h, deleted at 29d", () => {
    const { mediaPurgeAt } = communityRetention({
      removedAt: T0,
      involvesMinor: true,
      hasOpenReport: false,
    });
    expect(boundary((now) => communityMediaDue(mediaPurgeAt, now))).toEqual(
      KEPT_DELETED_NEVER_PAST_30,
    );
  });

  it("a replay at the academy's longest window (30) is due at 29 days", () => {
    const until = communityReplayUntil(T0, 30);
    expect(until).toEqual(at(29 * DAY));
    expect(boundary((now) => communityReplayDue(live({ replayUntil: until }), now))).toEqual(
      KEPT_DELETED_NEVER_PAST_30,
    );
  });

  it("a shorter academy window is kept as set", () => {
    expect(communityReplayUntil(T0, 7)).toEqual(at(7 * DAY));
    expect(communityReplayUntil(T0, 29)).toEqual(at(29 * DAY));
    expect(communityReplayUntil(T0, 0)).toBeNull();
  });

  it("a recording with no replay date goes 29 days after the stream ended", () => {
    expect(boundary((now) => communityReplayDue(live(), now))).toEqual(KEPT_DELETED_NEVER_PAST_30);
  });

  it("evidence goes 29 days after its review closes", () => {
    const closed = live({ endedAt: at(-60 * DAY), reviewHold: true, reviewClosedAt: T0 });
    expect(boundary((now) => communityReplayDue(closed, now))).toEqual(KEPT_DELETED_NEVER_PAST_30);
  });

  it("the purge's SQL cutoff is the same 29 days", () => {
    expect(communityMediaDeleteCutoff(at(29 * DAY))).toEqual(T0);
  });
});

describe("a held item is not deleted (child safety first)", () => {
  it("a recording under an open child-safety review is kept, however long it waits", () => {
    const held = live({ endedAt: at(-400 * DAY), reviewHold: true, reviewClosedAt: null });
    expect(communityReplayDue(held, T0)).toBe(false);
    // Not even a consent withdrawal or a past replay date deletes evidence under review (N1).
    expect(communityReplayDue({ ...held, noReplay: true }, T0)).toBe(false);
    expect(communityReplayDue({ ...held, replayUntil: at(-300 * DAY) }, T0)).toBe(false);
  });

  it("a removed clip with an open report keeps its media with the record, not 29 days", () => {
    const r = communityRetention({ removedAt: T0, involvesMinor: true, hasOpenReport: true });
    expect(r.mediaPurgeAt).toEqual(r.retainUntil);
    expect(communityMediaDue(r.mediaPurgeAt, at(29 * DAY))).toBe(false);
    expect(communityMediaDue(r.mediaPurgeAt, at(365 * DAY))).toBe(false);
  });

  it("media with no deletion date set is never due", () => {
    expect(communityMediaDue(null, at(1000 * DAY))).toBe(false);
  });

  it("a consent withdrawal in the audience deletes a replay that is not evidence at once (M4)", () => {
    expect(communityReplayDue(live({ noReplay: true }), T0)).toBe(true);
  });
});
