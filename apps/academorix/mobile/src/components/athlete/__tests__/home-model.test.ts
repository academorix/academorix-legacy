import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryView } from "@/src/components/ui/query-view";

import {
  nextUpBlock,
  pickNext,
  posterHasAction,
  replyWaiting,
  teamsBlock,
  topBlock,
} from "../home-model";

const NOW = new Date("2026-11-17T10:00:00.000Z");

const session = (
  id: string,
  startsAt: string,
  endsAt: string,
  over: { status?: "scheduled" | "cancelled"; replies?: string[] } = {},
) => ({
  id,
  event: { status: over.status ?? ("scheduled" as const), startsAt, endsAt },
  mine: (over.replies ?? []).map((status) => ({ status })),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("athlete Home state (QueryState → queryView)", () => {
  const base = { data: undefined, isError: false, error: null, fetchStatus: "fetching" };
  it("loads, fails, goes offline and is ready", () => {
    expect(queryView(base, true)).toBe("loading");
    expect(queryView({ ...base, isError: true, error: new Error("x") }, true)).toBe("error");
    expect(queryView(base, false)).toBe("offline");
    expect(queryView({ ...base, data: { enrollments: [] } }, true)).toBe("data");
  });
});

describe("pickNext", () => {
  const nowMs = NOW.getTime();
  it("is undefined while events are missing or empty", () => {
    expect(pickNext(undefined, nowMs)).toBeUndefined();
    expect(pickNext([], nowMs)).toBeUndefined();
  });

  it("skips cancelled sessions and sessions already over", () => {
    const cancelled = session("c", "2026-11-17T12:00:00Z", "2026-11-17T13:00:00Z", {
      status: "cancelled",
    });
    const over = session("o", "2026-11-17T08:00:00Z", "2026-11-17T09:00:00Z");
    expect(pickNext([cancelled, over], nowMs)).toBeUndefined();
  });

  it("keeps a session that is under way (ends now or later)", () => {
    const live = session("l", "2026-11-17T09:30:00Z", "2026-11-17T10:00:00.000Z");
    expect(pickNext([live], nowMs)?.id).toBe("l");
  });

  it("picks the soonest start, whatever the order it arrives in", () => {
    const a = session("a", "2026-11-19T10:00:00Z", "2026-11-19T11:00:00Z");
    const b = session("b", "2026-11-18T10:00:00Z", "2026-11-18T11:00:00Z");
    expect(pickNext([a, b], nowMs)?.id).toBe("b");
  });
});

describe("top block and the one accent action", () => {
  it("shows the poster with a next session and the tone pool without", () => {
    expect(topBlock(session("a", "x", "y"))).toBe("poster");
    expect(topBlock(undefined)).toBe("glow");
  });

  it("gives the poster the action when no reply is waiting", () => {
    const upcoming = "2026-11-18T10:00:00Z";
    expect(posterHasAction(session("a", upcoming, upcoming, { replies: ["going"] }))).toBe(true);
    expect(posterHasAction(session("a", upcoming, upcoming))).toBe(true);
  });

  it("takes it away while a reply is owed", () => {
    const upcoming = "2026-11-18T10:00:00Z";
    const owed = session("a", upcoming, upcoming, { replies: ["going", "pending"] });
    expect(replyWaiting(owed)).toBe(true);
    expect(posterHasAction(owed)).toBe(false);
  });

  it("does not wait on a reply once replies are closed", () => {
    const started = session("a", "2026-11-17T09:00:00Z", "2026-11-17T11:00:00Z", {
      replies: ["pending"],
    });
    expect(replyWaiting(started)).toBe(false);
    expect(posterHasAction(started)).toBe(true);
  });
});

describe("nextUpBlock", () => {
  it("shows the session, a loading card, or the empty state", () => {
    expect(nextUpBlock(session("a", "x", "y"), true)).toBe("session");
    expect(nextUpBlock(undefined, true)).toBe("loading");
    expect(nextUpBlock(undefined, false)).toBe("empty");
  });
});

describe("teamsBlock", () => {
  it("hides with no enrolment, a squad line for one, your teams for several", () => {
    expect(teamsBlock(0)).toBe("hidden");
    expect(teamsBlock(1)).toBe("squad");
    expect(teamsBlock(2)).toBe("teams");
  });
});
