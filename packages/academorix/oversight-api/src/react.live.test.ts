import { describe, expect, it } from "vitest";

import type { ChangeFeed, LiveStatus } from "./contracts/live";
import {
  changeFeedBackoffMs,
  changeFeedDelayMs,
  changeFeedStep,
  liveStatusPaceMs,
  surfaceIsStale,
  worstConnection,
} from "./react/live";

/*
 * The pure decisions of the live hooks (`useChanges`, `useLiveStatus`): what a feed answer asks of a
 * screen, how long to wait, and when a surface is old. No DOM, no React.
 */

const feed = (over: Partial<ChangeFeed> = {}): ChangeFeed => ({
  cursor: "ch1.5",
  changes: [],
  hasMore: false,
  reset: false,
  retryAfterSeconds: 5,
  ...over,
});
const change = (kind: ChangeFeed["changes"][number]["kind"], refresh: string[]) => ({
  cursor: "ch1.4",
  at: "2026-11-16T09:00:00.000Z",
  kind,
  refresh,
});

describe("the change feed step", () => {
  it("keeps the cursor and asks for nothing when nothing changed", () => {
    expect(changeFeedStep(feed())).toEqual({
      cursor: "ch1.5",
      refresh: [],
      reset: false,
      more: false,
    });
  });

  it("asks each root once, in the order they first came, however many changes name it", () => {
    const step = changeFeedStep(
      feed({
        changes: [
          change("alert.created", ["alerts", "session"]),
          change("count.changed", ["session", "overview"]),
          change("request.updated", ["requests", "session"]),
        ],
      }),
    );
    expect(step.refresh).toEqual(["alerts", "session", "overview", "requests"]);
  });

  it("passes reset and more on", () => {
    expect(changeFeedStep(feed({ reset: true }))).toMatchObject({ reset: true });
    expect(changeFeedStep(feed({ hasMore: true }))).toMatchObject({ more: true });
  });
});

describe("the poll delay", () => {
  it("follows the server's hint, never under a second nor over a minute", () => {
    expect(changeFeedDelayMs(feed({ retryAfterSeconds: 5 }))).toBe(5000);
    expect(changeFeedDelayMs(feed({ retryAfterSeconds: 0 }))).toBe(1000);
    expect(changeFeedDelayMs(feed({ retryAfterSeconds: 600 }))).toBe(60_000);
  });
  it("goes again at once when more waits, and starts at five seconds with no answer", () => {
    expect(changeFeedDelayMs(feed({ hasMore: true }))).toBe(250);
    expect(changeFeedDelayMs(undefined)).toBe(5000);
  });
});

describe("staleness", () => {
  const status = (connection: "live" | "delayed" | "offline", asOf: string): LiveStatus => ({
    serverNow: "2026-11-16T09:10:00.000Z",
    retryAfterSeconds: 30,
    surfaces: [
      { surface: "alerts", asOf, staleAfterSeconds: 60, connection },
      { surface: "wall", asOf, staleAfterSeconds: 300, connection: "live" },
    ],
  });
  const now = Date.parse("2026-11-16T09:10:00.000Z");

  it("is stale when the server says it is delayed or offline, or when asOf is past the limit", () => {
    expect(surfaceIsStale(status("live", "2026-11-16T09:09:30.000Z"), "alerts", now)).toBe(false);
    expect(surfaceIsStale(status("live", "2026-11-16T09:08:00.000Z"), "alerts", now)).toBe(true);
    expect(surfaceIsStale(status("delayed", "2026-11-16T09:09:59.000Z"), "alerts", now)).toBe(true);
    expect(surfaceIsStale(status("offline", "2026-11-16T09:09:59.000Z"), "alerts", now)).toBe(true);
    // A surface the official may not open, or no answer yet, is not stale.
    expect(surfaceIsStale(status("live", "2026-11-16T09:00:00.000Z"), "cases", now)).toBe(false);
    expect(surfaceIsStale(undefined, "alerts", now)).toBe(false);
  });

  it("names the worst connection of the surfaces a screen shows", () => {
    const s = status("delayed", "2026-11-16T09:09:59.000Z");
    expect(worstConnection(s, ["alerts", "wall"])).toBe("delayed");
    expect(worstConnection(s, ["wall"])).toBe("live");
    expect(worstConnection(undefined, ["wall"])).toBe("live");
    expect(
      worstConnection(
        {
          ...s,
          surfaces: [
            ...s.surfaces,
            { surface: "calls", asOf: s.serverNow, staleAfterSeconds: 10, connection: "offline" },
          ],
        },
        ["calls", "alerts"],
      ),
    ).toBe("offline");
  });
});

describe("the wait after the feed could not be asked", () => {
  it("is the normal wait while asks are answered", () => {
    expect(changeFeedBackoffMs(5000, 0)).toBe(5000);
  });
  it("doubles for each failure in a row and never passes a minute", () => {
    expect(changeFeedBackoffMs(5000, 1)).toBe(10_000);
    expect(changeFeedBackoffMs(5000, 2)).toBe(20_000);
    expect(changeFeedBackoffMs(5000, 3)).toBe(40_000);
    expect(changeFeedBackoffMs(5000, 4)).toBe(60_000);
    expect(changeFeedBackoffMs(5000, 40)).toBe(60_000);
  });
});

describe("the pace of the status poll", () => {
  it("follows the server's hint, within five seconds and five minutes", () => {
    expect(liveStatusPaceMs(30)).toBe(30_000);
    expect(liveStatusPaceMs(45)).toBe(45_000);
    expect(liveStatusPaceMs(1)).toBe(5_000);
    expect(liveStatusPaceMs(0)).toBe(5_000);
    expect(liveStatusPaceMs(3600)).toBe(300_000);
  });

  it("waits half a minute until the server has said", () => {
    expect(liveStatusPaceMs(undefined)).toBe(30_000);
    expect(liveStatusPaceMs(Number.NaN)).toBe(30_000);
  });
});
