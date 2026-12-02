/**
 * @file The 30-minute cap of the AI sockets `ai.stream` and `ai.step` (ACA-3065). Pure: fake
 * time, an in-memory socket (`#lib/realtime/fake-socket`), the handlers' socket shells with the
 * generation / step faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSocket } from "#lib/realtime/fake-socket";
import {
  MAX_LIFETIME_MS,
  serveStepSocket,
  serveStreamSocket,
  type AiFrame,
} from "../functions/socket-lifetime.function";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;

/** Resolves after `ms` of (fake) time. */
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Resolves when `signal` aborts. */
const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });

describe("ai.stream socket (serveStreamSocket)", () => {
  it("the cap is 30 minutes, the same as the other capped sockets", () => {
    expect(MAX_LIFETIME_MS).toBe(30 * MINUTE);
  });

  it("closes at 30 minutes while the request frame is still awaited, without a generation", async () => {
    const s = fakeSocket<AiFrame, string>();
    const generate = vi.fn(async () => undefined);
    let ended = false;
    const done = serveStreamSocket(s, "generate", generate).then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    expect(s.closes).toBe(0);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(s.closes).toBe(1);
    expect(generate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("activity does not extend it: frames every minute, still closed at 30 minutes", async () => {
    const s = fakeSocket<AiFrame, string>();
    const generate = vi.fn(async () => undefined);
    const done = serveStreamSocket(s, "generate", generate);
    for (let m = 1; m < 30; m++) {
      await vi.advanceTimersByTimeAsync(MINUTE);
      s.push({ t: "ping" });
    }
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 29 * MINUTE - 1);
    expect(s.closes).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(s.closes).toBe(1);
    expect(generate).not.toHaveBeenCalled();
  });

  it("a generation still running at 30 minutes is closed once and sends nothing more", async () => {
    const s = fakeSocket<AiFrame, string>();
    let openAfter: boolean | null = null;
    const done = serveStreamSocket(s, "generate", async (_req, out) => {
      // A delta every minute for 40 minutes (activity), then `done`.
      for (let m = 1; m <= 40; m++) {
        await sleep(MINUTE);
        await out.send(`delta ${m}`);
      }
      openAfter = out.open;
      await out.send("done");
    });
    s.push({ t: "generate" });
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    expect(s.closes).toBe(0);
    expect(s.sent.length).toBe(29);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.closes).toBe(1);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await done;
    expect(openAfter).toBe(false);
    expect(s.sent.length).toBe(29);
    expect(s.sent).not.toContain("done");
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a socket that ended first is not affected: one close, no timer left", async () => {
    const s = fakeSocket<AiFrame, string>();
    const done = serveStreamSocket(s, "generate", async (_req, out) => {
      await sleep(MINUTE);
      await out.send("done");
    });
    s.push({ t: "generate" });
    await vi.advanceTimersByTimeAsync(MINUTE);
    await done;
    expect(s.sent).toEqual(["done"]);
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * MAX_LIFETIME_MS);
    expect(s.closes).toBe(1);
  });

  it("the product closing first ends the socket and leaves no timer", async () => {
    const s = fakeSocket<AiFrame, string>();
    const generate = vi.fn(async () => undefined);
    const done = serveStreamSocket(s, "generate", generate);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    s.clientClose();
    await done;
    expect(generate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(1);
  });
});

describe("ai.step socket (serveStepSocket)", () => {
  it("closes at 30 minutes while the step frame is still awaited, without a step", async () => {
    const s = fakeSocket<AiFrame, string>();
    const run = vi.fn(async () => undefined);
    const done = serveStepSocket(s, "step", run);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    expect(s.closes).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(s.closes).toBe(1);
    expect(run).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an admission still pending at 30 minutes is aborted and sends nothing afterwards", async () => {
    const s = fakeSocket<AiFrame, string>();
    let abortedAt: number | null = null;
    let sentAfter: boolean | null = null;
    const done = serveStepSocket(s, "step", async (_req, session) => {
      void aborted(session.abort.signal).then(() => (abortedAt = Date.now()));
      // The admission (gate, limits, credit) takes 35 minutes.
      await sleep(35 * MINUTE);
      sentAfter = await session.send("part");
    });
    const opened = Date.now();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    s.push({ t: "step" }); // the step frame comes late; the cap still counts from the open
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 10 * MINUTE - 1);
    expect(s.closes).toBe(0);
    expect(abortedAt).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(s.closes).toBe(1);
    expect(abortedAt).toBe(opened + MAX_LIFETIME_MS);
    // The admission ends at 45 minutes (the frame came at 10, it took 35).
    await vi.advanceTimersByTimeAsync(15 * MINUTE);
    await done;
    expect(sentAfter).toBe(false);
    expect(s.sent).toEqual([]);
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("activity does not extend it: a part every minute, the provider call aborted at 30 minutes", async () => {
    const s = fakeSocket<AiFrame, string>();
    let closedSeen = false;
    const done = serveStepSocket(s, "step", async (_req, session) => {
      while (!session.abort.signal.aborted) {
        await sleep(MINUTE);
        if (!(await session.send("part"))) break;
      }
      closedSeen = session.closed();
    });
    s.push({ t: "step" });
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    expect(s.closes).toBe(0);
    expect(s.sent.length).toBe(29);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(MINUTE);
    await done;
    expect(closedSeen).toBe(true);
    expect(s.sent.length).toBe(29);
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a step that ended first is not affected: one close, no timer left", async () => {
    const s = fakeSocket<AiFrame, string>();
    const done = serveStepSocket(s, "step", async (_req, session) => {
      await sleep(MINUTE);
      await session.send("done");
    });
    s.push({ t: "step" });
    await vi.advanceTimersByTimeAsync(MINUTE);
    await done;
    expect(s.sent).toEqual(["done"]);
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * MAX_LIFETIME_MS);
    expect(s.closes).toBe(1);
  });

  it("the product stopping (a later frame) aborts the step before the cap, as before", async () => {
    const s = fakeSocket<AiFrame, string>();
    const done = serveStepSocket(s, "step", async (_req, session) => {
      await aborted(session.abort.signal);
    });
    s.push({ t: "step" });
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    s.push({ t: "stop" });
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(1);
  });

  it("a first frame of another kind ends the socket at once", async () => {
    const s = fakeSocket<AiFrame, string>();
    const run = vi.fn(async () => undefined);
    const done = serveStepSocket(s, "step", run);
    s.push({ t: "other" });
    await done;
    expect(run).not.toHaveBeenCalled();
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
