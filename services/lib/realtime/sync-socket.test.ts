/**
 * The sync sockets' lifetime cap and revocation check (ACA-2769), on fake time: a live answer is
 * trusted for at most 60 s, the next frame after a revocation is refused with `signed_out` and the
 * socket closes, an unanswered (or too slow) check fails closed (`unavailable`), a quiet socket is
 * asked again the moment its last answer runs out (w1v), a valid caller's frames keep flowing
 * across the window, and every socket closes at 30 minutes with no error frame. Pure: no Encore
 * runtime.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASK_TIMEOUT_MS,
  ConnectionGuard,
  MAX_LIFETIME_MS,
  REVALIDATE_MS,
  guardFrames,
  serveGuarded,
  type ConnectionVerdict,
  type GuardedSocket,
  type SocketRefusal,
} from "./sync-socket";

/** A socket the test feeds frame by frame; `close` ends its frames like a closed WebSocket. */
function socket<In>() {
  const queue: In[] = [];
  const waiting: ((r: IteratorResult<In, undefined>) => void)[] = [];
  let closed = false;
  const refusals: SocketRefusal[] = [];
  let closes = 0;
  const flush = () => {
    // Answer each waiting read with a frame, or with the end once the socket ended.
    for (let w = waiting.shift(); w; w = waiting.shift()) {
      if (queue.length) w({ done: false, value: queue.shift()! });
      else if (closed) w({ done: true, value: undefined });
      else {
        waiting.unshift(w);
        return;
      }
    }
  };
  const s: GuardedSocket<In> = {
    frames: {
      [Symbol.asyncIterator]: () => ({
        next: () =>
          new Promise<IteratorResult<In, undefined>>((resolve) => {
            waiting.push(resolve);
            flush();
          }),
      }),
    },
    refuse: (code) => void refusals.push(code),
    close: () => {
      closes++;
      closed = true;
      flush();
    },
  };
  return {
    s,
    push: (f: In) => {
      queue.push(f);
      flush();
    },
    /** The client goes away. */
    hangUp: () => {
      closed = true;
      flush();
    },
    refusals,
    closes: () => closes,
  };
}

/** identity, faked: its current answer and how many times it was asked. */
function identity(first: ConnectionVerdict = "live") {
  let verdict: ConnectionVerdict | "throw" = first;
  let asked = 0;
  return {
    set: (v: ConnectionVerdict | "throw") => (verdict = v),
    asked: () => asked,
    ask: async (): Promise<ConnectionVerdict> => {
      asked++;
      if (verdict === "throw") throw new Error("identity down");
      return verdict;
    },
  };
}

/** Let pending promises and the frames loop settle (fake timers do not run microtasks). */
const settle = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ConnectionGuard", () => {
  it("trusts a live answer for at most 60 s from the question", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    expect(await g.verify()).toBeNull();
    expect(id.asked()).toBe(1);
    vi.advanceTimersByTime(REVALIDATE_MS - 1);
    expect(await g.verify()).toBeNull();
    expect(id.asked()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(await g.verify()).toBeNull();
    expect(id.asked()).toBe(2);
  });

  it("counts the window from the question, not from a slow answer", async () => {
    let release: (v: ConnectionVerdict) => void = () => undefined;
    let asked = 0;
    const g = new ConnectionGuard(() => {
      asked++;
      return new Promise<ConnectionVerdict>((r) => (release = r));
    });
    const first = g.verify();
    vi.advanceTimersByTime(10_000);
    release("live");
    expect(await first).toBeNull();
    vi.advanceTimersByTime(REVALIDATE_MS - 10_000);
    void g.verify();
    expect(asked).toBe(2);
  });

  it("asks once for concurrent checks", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const all = await Promise.all([g.verify(), g.verify(), g.verify()]);
    expect(all).toEqual([null, null, null]);
    expect(id.asked()).toBe(1);
  });

  it("a revocation is signed_out and final", async () => {
    const id = identity("revoked");
    const g = new ConnectionGuard(id.ask);
    expect(await g.verify()).toBe("signed_out");
    id.set("live");
    vi.advanceTimersByTime(REVALIDATE_MS * 5);
    expect(await g.verify()).toBe("signed_out");
    expect(id.asked()).toBe(1);
    expect(g.decided).toBe("signed_out");
  });

  it("an answer slower than ASK_TIMEOUT_MS is unavailable, whatever it says later (w1v)", async () => {
    let release: (v: ConnectionVerdict) => void = () => undefined;
    const g = new ConnectionGuard(() => new Promise<ConnectionVerdict>((r) => (release = r)));
    const pending = g.verify();
    vi.advanceTimersByTime(ASK_TIMEOUT_MS - 1);
    await settle();
    expect(g.decided).toBeNull();
    vi.advanceTimersByTime(1);
    expect(await pending).toBe("unavailable");
    release("live");
    await settle();
    expect(await g.verify()).toBe("unavailable");
  });

  it("fails closed when identity cannot answer", async () => {
    const id = identity();
    id.set("throw");
    expect(await new ConnectionGuard(id.ask).verify()).toBe("unavailable");
    const id2 = identity("unavailable");
    expect(await new ConnectionGuard(id2.ask).verify()).toBe("unavailable");
  });
});

describe("serveGuarded", () => {
  it("a valid caller's frames keep flowing across the cache window", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(sock.s, g, async (f) => void handled.push(f));
    for (let i = 0; i < 5; i++) {
      sock.push(`u${i}`);
      await settle();
      vi.advanceTimersByTime(45_000);
    }
    await settle();
    expect(handled).toEqual(["u0", "u1", "u2", "u3", "u4"]);
    expect(id.asked()).toBeGreaterThanOrEqual(3);
    expect(sock.refusals).toEqual([]);
    sock.hangUp();
    expect(await done).toBe("closed");
  });

  it("refuses the next write after a revocation (within 60 s) and closes with signed_out", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(sock.s, g, async (f) => void handled.push(f));
    sock.push("before");
    await settle();
    expect(handled).toEqual(["before"]);
    // Revoked now (deleted, key revoked, signed out or removed: identity says "revoked").
    id.set("revoked");
    vi.advanceTimersByTime(REVALIDATE_MS);
    sock.push("after");
    await settle();
    expect(handled).toEqual(["before"]);
    expect(sock.refusals).toEqual(["signed_out"]);
    expect(sock.closes()).toBe(1);
    expect(await done).toBe("signed_out");
  });

  it("a write inside the window is the only one let through after a revocation", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(
      sock.s,
      g,
      async (f) => void handled.push(f),
      // The quiet check would close the socket first at exactly 60 s; keep it out of the way here.
      { quietCheckMs: MAX_LIFETIME_MS },
    );
    sock.push("a");
    await settle();
    id.set("revoked");
    vi.advanceTimersByTime(REVALIDATE_MS - 1);
    sock.push("b");
    await settle();
    vi.advanceTimersByTime(1);
    sock.push("c");
    await settle();
    expect(handled).toEqual(["a", "b"]);
    expect(sock.refusals).toEqual(["signed_out"]);
    expect(await done).toBe("signed_out");
  });

  it("closes a quiet socket within a minute of the revocation", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const done = serveGuarded(sock.s, g, async () => undefined);
    sock.push("hello");
    await settle();
    id.set("revoked");
    vi.advanceTimersByTime(REVALIDATE_MS);
    await settle();
    expect(sock.refusals).toEqual(["signed_out"]);
    expect(sock.closes()).toBe(1);
    expect(await done).toBe("signed_out");
  });

  it("closes a quiet socket within 60 s of a revocation when its last answer came mid-minute (w1v)", async () => {
    // The out-of-phase case: the last live answer was asked at 30 s (a frame), the revocation is
    // at 31 s. A fixed once-a-minute timer (60 s, 120 s) found the answer still trusted at 60 s and
    // closed only at 120 s: an Assistant agent turn writing as the member, with no new frame, ran
    // 89 s past the revocation. The quiet check now follows the answer's window: closed at 90 s.
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(sock.s, g, async (f) => void handled.push(f));
    vi.advanceTimersByTime(30_000);
    sock.push("starts a long turn");
    await settle();
    expect(handled).toEqual(["starts a long turn"]);
    vi.advanceTimersByTime(1_000);
    id.set("revoked");
    // The old fixed tick at 60 s: the 30 s answer is still trusted, nothing happens.
    vi.advanceTimersByTime(29_000);
    await settle();
    expect(sock.closes()).toBe(0);
    vi.advanceTimersByTime(30_000 - 1);
    await settle();
    expect(sock.closes()).toBe(0);
    vi.advanceTimersByTime(1);
    await settle();
    expect(sock.refusals).toEqual(["signed_out"]);
    expect(sock.closes()).toBe(1);
    expect(await done).toBe("signed_out");
  });

  it("a frame held behind a slow question is not applied (w1v)", async () => {
    let release: (v: ConnectionVerdict) => void = () => undefined;
    let asked = 0;
    const g = new ConnectionGuard(() => {
      asked++;
      return new Promise<ConnectionVerdict>((r) => (release = r));
    });
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(sock.s, g, async (f) => void handled.push(f), {
      quietCheckMs: MAX_LIFETIME_MS,
    });
    sock.push("write");
    await settle();
    expect(asked).toBe(1);
    vi.advanceTimersByTime(ASK_TIMEOUT_MS);
    await settle();
    release("live");
    await settle();
    expect(handled).toEqual([]);
    expect(sock.refusals).toEqual(["unavailable"]);
    expect(await done).toBe("unavailable");
  });

  it("fails closed with unavailable when identity cannot answer", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(sock.s, g, async (f) => void handled.push(f), {
      quietCheckMs: MAX_LIFETIME_MS,
    });
    id.set("throw");
    vi.advanceTimersByTime(REVALIDATE_MS);
    sock.push("x");
    await settle();
    expect(handled).toEqual([]);
    expect(sock.refusals).toEqual(["unavailable"]);
    expect(await done).toBe("unavailable");
  });

  it("closes at 30 minutes with no error frame, however live the caller is", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const handled: string[] = [];
    const done = serveGuarded(sock.s, g, async (f) => void handled.push(f));
    for (let m = 0; m < 29; m++) {
      sock.push(`m${m}`);
      await settle();
      vi.advanceTimersByTime(60_000);
      await settle();
    }
    expect(sock.closes()).toBe(0);
    vi.advanceTimersByTime(MAX_LIFETIME_MS - 29 * 60_000);
    await settle();
    expect(sock.closes()).toBe(1);
    expect(sock.refusals).toEqual([]);
    expect(await done).toBe("lifetime");
    expect(handled).toHaveLength(29);
  });

  it("stops its timers when the client goes away", async () => {
    const id = identity();
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const done = serveGuarded(sock.s, g, async () => undefined);
    sock.hangUp();
    expect(await done).toBe("closed");
    const asked = id.asked();
    vi.advanceTimersByTime(MAX_LIFETIME_MS * 2);
    await settle();
    expect(id.asked()).toBe(asked);
    expect(sock.closes()).toBe(0);
  });

  it("guardFrames: refused before the first frame is handled when already revoked", async () => {
    const id = identity("revoked");
    const g = new ConnectionGuard(id.ask);
    const sock = socket<string>();
    const gf = guardFrames(sock.s, g);
    const seen: string[] = [];
    const run = (async () => {
      for await (const f of gf.frames) seen.push(f);
    })();
    sock.push("first");
    await settle();
    await run;
    gf.stop();
    expect(seen).toEqual([]);
    expect(gf.ended()).toBe("signed_out");
    expect(sock.refusals).toEqual(["signed_out"]);
  });
});
