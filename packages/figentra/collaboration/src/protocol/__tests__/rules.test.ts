import { describe, expect, it } from "vitest";

import {
  isContentFree,
  parseDocClientMessage,
  parsePresenceClientMessage,
  parseRoom,
} from "../protocol";
import {
  Announcer,
  SeqGate,
  StateCoalescer,
  WindowLimiter,
  backoffDelay,
  colourFor,
  participantsBucket,
  truncateParticipants,
} from "../rules";

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

const p = (i: number) => ({
  userId: `usr_${String(i).padStart(8, "0")}`,
  name: `P${i}`,
  avatarRef: null,
  colour: i % 8,
  state: "viewing" as const,
  agent: false,
});

describe("rooms", () => {
  it("parses well-formed room ids only", () => {
    expect(parseRoom("board:brd_01JABCDEFG")).toEqual({ type: "board", id: "brd_01JABCDEFG" });
    expect(parseRoom("tenant:ten_01JABCDEFG")).toBeNull();
    expect(parseRoom("board:../../x")).toBeNull();
    expect(parseRoom("board")).toBeNull();
    expect(parseRoom(42)).toBeNull();
  });

  it("parses thread room ids", () => {
    expect(parseRoom("thread:thr_abc123")).toEqual({ type: "thread", id: "thr_abc123" });
    expect(parseRoom("thread:")).toBeNull();
    expect(parseRoom("thread:x")).toBeNull();
  });

  it("drops malformed client frames", () => {
    expect(parsePresenceClientMessage({ t: "join", room: "board:brd_01JABCDEFG" })).toEqual({
      t: "join",
      room: "board:brd_01JABCDEFG",
    });
    expect(
      parsePresenceClientMessage({ t: "state", room: "board:brd_01JABCDEFG", state: "x" }),
    ).toBeNull();
    expect(parsePresenceClientMessage({ t: "nope" })).toBeNull();
    expect(parseDocClientMessage({ t: "update", update: "not base64!" })).toBeNull();
    expect(
      parseDocClientMessage({ t: "aware", cursor: { x: 1, y: Number.NaN }, selection: [1, "a"] }),
    ).toEqual({ t: "aware", cursor: null, selection: ["a"] });
  });

  it("keeps a whole step and a finite, positive viewport in an aware frame, and nothing else", () => {
    const viewport = { x: -2, y: 0, w: 52.5, h: 68 };
    expect(
      parseDocClientMessage({
        t: "aware",
        cursor: null,
        selection: [],
        view: { step: 3, viewport },
      }),
    ).toEqual({ t: "aware", cursor: null, selection: [], view: { step: 3, viewport } });
    const none = { t: "aware", cursor: null, selection: [] };
    const refused: unknown[] = [
      { step: 1.5, viewport },
      { step: -1, viewport },
      { step: 51, viewport },
      { step: 1, viewport: { ...viewport, w: 0 } },
      { step: 1, viewport: { ...viewport, x: Number.POSITIVE_INFINITY } },
      { step: 1 },
      "step 1",
    ];
    for (const view of refused)
      expect(parseDocClientMessage({ t: "aware", cursor: null, selection: [], view })).toEqual(
        none,
      );
    // Only the step and the four numbers travel: anything else on it is dropped.
    expect(
      parseDocClientMessage({
        t: "aware",
        cursor: null,
        selection: [],
        view: { step: 1, viewport: { ...viewport, label: "Sara" }, note: "x" },
      }),
    ).toEqual({ ...none, view: { step: 1, viewport } });
  });
});

describe("Property 5: presence events carry no record content", () => {
  it("accepts identity / state / version fields and rejects anything else", () => {
    expect(isContentFree({ t: "joined", room: "board:x", seq: 1, participant: p(1) })).toBe(true);
    expect(isContentFree({ t: "record_changed", room: "r", seq: 2, version: 3, by: "Sara" })).toBe(
      true,
    );
    expect(isContentFree({ t: "joined", room: "r", seq: 1, title: "U10 board" })).toBe(false);
    expect(
      isContentFree({ t: "joined", room: "r", seq: 1, participant: { ...p(1), email: "x@y" } }),
    ).toBe(false);
  });
});

describe("Property 6: reconnect backoff is bounded", () => {
  it("1, 2, 4 … capped at 30 s", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 50].map(backoffDelay)).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
    ]);
  });
});

describe("Property 4: per-room ordering and dedupe", () => {
  it("delivers strictly increasing seq, each at most once, under redelivery and shuffles", () => {
    for (let s = 1; s <= 50; s++) {
      const r = rng(s);
      const events = Array.from({ length: 40 }, (_, i) => i + 1);
      const deliveries = [...events, ...events.filter(() => r() < 0.5)].sort(() => r() - 0.5);
      const g = new SeqGate();
      const out = deliveries.filter((seq) => g.pass("room", seq));
      for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1]!);
      expect(new Set(out).size).toBe(out.length);
    }
  });

  it("a snapshot resets the room", () => {
    const g = new SeqGate();
    g.reset("r", 10);
    expect(g.pass("r", 9)).toBe(false);
    expect(g.pass("r", 11)).toBe(true);
  });
});

describe("3.6 coalescing", () => {
  it("passes 10 changes per second, then keeps only the latest once per second", () => {
    const c = new StateCoalescer<string>();
    const sent: string[] = [];
    for (let i = 0; i < 15; i++) {
      const d = c.offer(`s${i}`, 1000 + i);
      if (d.action === "send") sent.push(d.state);
    }
    expect(sent).toHaveLength(10);
    expect(c.flush(1500)).toBeNull();
    expect(c.flush(2000)).toBe("s14");
    expect(c.flush(3000)).toBeNull();
  });

  it("rejects beyond 100 per second", () => {
    const c = new StateCoalescer<number>();
    let last: string = "";
    for (let i = 0; i < 101; i++) last = c.offer(i, 5000).action;
    expect(last).toBe("reject");
  });

  it("window limiter", () => {
    const l = new WindowLimiter(3);
    expect([0, 1, 2, 3].map((t) => l.take(t))).toEqual([true, true, true, false]);
    expect(l.take(1000)).toBe(true);
  });
});

describe("Property 9: large rooms truncate predictably", () => {
  it("lists min(n,5) plus total when n > 50", () => {
    for (let n = 1; n <= 200; n++) {
      const all = Array.from({ length: n }, (_, i) => p(i));
      const t = truncateParticipants(all);
      expect(t.total).toBe(n);
      expect(t).toMatchObject({
        truncated: n > 50,
        participants: n > 50 ? all.slice(0, 5) : all,
      });
    }
  });
});

describe("Property 10: announcements are rate-limited", () => {
  it("at most one per room per 10 s regardless of event rate", () => {
    const a = new Announcer();
    const r = rng(7);
    const times: number[] = [];
    let t = 0;
    for (let i = 0; i < 500; i++) {
      t += Math.floor(r() * 400);
      if (a.allow("room", t)) times.push(t);
    }
    for (let i = 1; i < times.length; i++)
      expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(10_000);
    expect(a.allow("other", t)).toBe(true);
  });
});

describe("presentation helpers", () => {
  it("colour is stable and in range; buckets are enums", () => {
    expect(colourFor("usr_a")).toBe(colourFor("usr_a"));
    for (let i = 0; i < 100; i++) expect(colourFor(`usr_${i}`)).toBeLessThan(8);
    expect([1, 2, 4, 8, 30].map(participantsBucket)).toEqual(["1", "2", "3-5", "6-10", "11+"]);
  });
});
