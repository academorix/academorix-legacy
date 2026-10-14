import { describe, expect, it, vi } from "vitest";

import { queryKeys } from ".";
import { createChangeFeed, parseLiveFrame } from "../http/live-changes";
import { createInvalidationBatcher, LIVE_RESOURCE_KEYS, liveKeysFor } from "./live";
import { regionKeys } from "./regions";
import { rosterKeys } from "./rosters";
import { scheduleKeys } from "./scheduling";
import { tenancyKeys } from "./tenancy";

/** True when `prefix` is a prefix of `key` (react-query's partial matching). */
const prefixes = (prefix: readonly unknown[], key: readonly unknown[]) =>
  prefix.every((p, i) => JSON.stringify(p) === JSON.stringify(key[i]));
const hits = (resource: string, key: readonly unknown[]) =>
  liveKeysFor([resource]).some((p) => prefixes(p, key));

describe("LIVE_RESOURCE_KEYS — resource → query key prefixes", () => {
  it("an athlete change reaches the athlete lists, profile, households and rosters", () => {
    expect(hits("athlete", queryKeys.adminAthletePage({}))).toBe(true);
    expect(hits("athlete", queryKeys.adminAthletes())).toBe(true);
    expect(hits("athlete", queryKeys.adminAthlete("ath_1"))).toBe(true);
    expect(hits("athlete", queryKeys.athleteTimeline("ath_1"))).toBe(true);
    expect(hits("athlete", queryKeys.adminHouseholds())).toBe(true);
    expect(hits("athlete", rosterKeys.board(null))).toBe(true);
    expect(hits("athlete", queryKeys.adminSeasons)).toBe(false);
  });

  it("an event change reaches the schedule board, event lists and coach home", () => {
    expect(hits("event", scheduleKeys.board({ from: "a", to: "b" }))).toBe(true);
    expect(hits("event", queryKeys.events({ from: "a", to: "b" } as never))).toBe(true);
    expect(hits("event", queryKeys.event("evt_1"))).toBe(true);
    expect(hits("event", queryKeys.adminEvents({ from: "a", to: "b" }))).toBe(true);
    expect(hits("event", queryKeys.coachToday)).toBe(true);
    // Feed settings are not session data.
    expect(hits("event", scheduleKeys.feeds)).toBe(false);
  });

  it("a season change reaches the seasons list, season detail, structure and tenancy", () => {
    expect(hits("season", queryKeys.adminSeasons)).toBe(true);
    expect(hits("season", queryKeys.adminSeason("sea_1"))).toBe(true);
    expect(hits("season", queryKeys.adminStructure)).toBe(true);
    expect(hits("season", tenancyKeys.snapshot)).toBe(true);
    expect(hits("season", queryKeys.adminAthletePage({}))).toBe(false);
  });

  it("scope and team changes reach the structure, regions and team screens", () => {
    expect(hits("scope", tenancyKeys.snapshot)).toBe(true);
    expect(hits("scope", regionKeys.board)).toBe(true);
    expect(hits("scope", queryKeys.adminStructure)).toBe(true);
    expect(hits("team", queryKeys.adminTeams)).toBe(true);
    expect(hits("team", queryKeys.team("tea_1"))).toBe(true);
    expect(hits("team", queryKeys.myTeams)).toBe(true);
  });

  it("never names the whole 'admin' or 'audit' roots (too broad for a notice)", () => {
    for (const keys of Object.values(LIVE_RESOURCE_KEYS))
      for (const k of keys) {
        expect(k).not.toEqual(["admin"]);
        expect(k[0]).not.toBe("audit");
      }
  });

  it("dedupes across resources and ignores unknown ones", () => {
    const keys = liveKeysFor(["season", "team", "nope", "toString"]);
    const ids = keys.map((k) => JSON.stringify(k));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(JSON.stringify(["tenancy"]));
    expect(liveKeysFor(["nope", "constructor"])).toEqual([]);
  });
});

function fakeTimers() {
  let t = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, x]) => x.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = due[1].at;
        due[1].fn();
      }
      t = end;
    },
  };
}

describe("createInvalidationBatcher", () => {
  it("coalesces a burst into one flush after the quiet period", () => {
    const clock = fakeTimers();
    const flushed: string[][][] = [];
    const b = createInvalidationBatcher({ ...clock, flush: (k) => flushed.push(k), delayMs: 400 });
    b.add("athlete");
    clock.advance(100);
    b.add("athlete");
    b.add("season");
    clock.advance(399);
    expect(flushed).toHaveLength(0);
    clock.advance(1);
    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toEqual(liveKeysFor(["athlete", "season"]));
  });

  it("a steady stream still flushes by maxWait", () => {
    const clock = fakeTimers();
    let n = 0;
    const b = createInvalidationBatcher({
      ...clock,
      flush: () => n++,
      delayMs: 400,
      maxWaitMs: 1_000,
    });
    for (let i = 0; i < 10; i++) {
      b.add("event");
      clock.advance(300);
    }
    expect(n).toBeGreaterThanOrEqual(2);
  });

  it("unknown resources schedule nothing; addAll covers every mapped key; dispose cancels", () => {
    const clock = fakeTimers();
    const flushed: string[][][] = [];
    const b = createInvalidationBatcher({ ...clock, flush: (k) => flushed.push(k) });
    b.add("unknown");
    clock.advance(5_000);
    expect(flushed).toHaveLength(0);
    b.addAll();
    clock.advance(5_000);
    expect(flushed[0]).toEqual(liveKeysFor(Object.keys(LIVE_RESOURCE_KEYS)));
    b.add("athlete");
    b.dispose();
    clock.advance(5_000);
    expect(flushed).toHaveLength(1);
  });
});

describe("the change feed", () => {
  it("parses change frames and ignores hello, ping and junk", () => {
    expect(
      parseLiveFrame({ t: "change", resource: "athlete", id: "ath_1", op: "update", at: "x" }),
    ).toEqual({ resource: "athlete", id: "ath_1", op: "update", at: "x" });
    expect(parseLiveFrame({ t: "hello" })).toBeNull();
    expect(parseLiveFrame({ t: "ping" })).toBeNull();
    expect(parseLiveFrame({ t: "change", resource: "athlete", id: "a", op: "drop" })).toBeNull();
    expect(parseLiveFrame("change")).toBeNull();
  });

  it("opens on the first subscriber, reports a reconnect, and closes after the last", () => {
    const sockets: { h: Parameters<Parameters<typeof createChangeFeed>[0]>[1]; closed: boolean }[] =
      [];
    const feed = createChangeFeed((_path, h) => {
      const s = { h, closed: false };
      sockets.push(s);
      return { send: () => undefined, close: () => void (s.closed = true) };
    });
    const seen: string[] = [];
    const off = feed.subscribe({
      change: (c) => seen.push(`${c.resource}:${c.op}`),
      reconnected: () => seen.push("reconnected"),
    });
    expect(sockets).toHaveLength(1);
    sockets[0]!.h.onOpen();
    sockets[0]!.h.onMessage({ t: "change", resource: "event", id: "evt_1", op: "create" });
    expect(seen).toEqual(["event:create"]);
    vi.useFakeTimers();
    try {
      sockets[0]!.h.onClose({ final: false });
      vi.advanceTimersByTime(1_000); // first backoff step
      expect(sockets).toHaveLength(2);
      sockets[1]!.h.onOpen();
      expect(seen).toEqual(["event:create", "reconnected"]);
      off();
      expect(sockets[1]!.closed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
