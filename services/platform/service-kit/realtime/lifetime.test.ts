/**
 * @file The two-way socket lifetime cap (ACA-2769). Pure: fake time, an in-memory socket.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSocket } from "./fake-socket";
import { framesWhile, lifetime, MAX_LIFETIME_MS } from "./lifetime";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Reads `frames` into `got` until it ends. */
const drain = async (frames: AsyncIterable<unknown>, got: unknown[]) => {
  for await (const f of frames) got.push(f);
};

describe("lifetime", () => {
  it("is 30 minutes, the same as live / messaging / community", () => {
    expect(MAX_LIFETIME_MS).toBe(30 * 60_000);
  });

  it("closes once at the cap and ends", async () => {
    const close = vi.fn();
    const life = lifetime(close);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    expect(close).not.toHaveBeenCalled();
    expect(life.open).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(life.open).toBe(false);
    await expect(life.ended).resolves.toBeUndefined();
    life.end();
    expect(close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("end() before the cap clears the timer and never closes", async () => {
    const close = vi.fn();
    const life = lifetime(close);
    life.end();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * MAX_LIFETIME_MS);
    expect(close).not.toHaveBeenCalled();
  });

  it("a close that throws (already closed) is swallowed", async () => {
    const life = lifetime(() => {
      throw new Error("closed");
    });
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(life.open).toBe(false);
  });
});

describe("framesWhile", () => {
  it("hands out frames before the cap and ends at the cap", async () => {
    const s = fakeSocket();
    const life = lifetime(() => s.close());
    const got: unknown[] = [];
    const done = drain(framesWhile(s, life), got);
    s.push(1);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    s.push(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual([1, 2]);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(s.closes).toBe(1);
  });

  it("a client that ignores the close can't keep writing, and a hung receive doesn't hold it", async () => {
    const s = fakeSocket({ deaf: true });
    const life = lifetime(() => s.close());
    const got: unknown[] = [];
    const done = drain(framesWhile(s, life), got);
    s.push("before");
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    await done;
    s.push("after");
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual(["before"]);
  });

  it("ends when the client closes first; end() leaves no timer", async () => {
    const s = fakeSocket();
    const close = vi.fn();
    const life = lifetime(close);
    const got: unknown[] = [];
    const done = drain(framesWhile(s, life), got);
    s.push("a");
    s.clientClose();
    await done;
    life.end();
    expect(got).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(close).not.toHaveBeenCalled();
  });

  it("an errored stream throws to the caller", async () => {
    const broken: AsyncIterable<unknown> = {
      [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error("dropped")) }),
    };
    const life = lifetime(() => undefined);
    await expect(drain(framesWhile(broken, life), [])).rejects.toThrow("dropped");
    life.end();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a life already ended hands out nothing", async () => {
    const s = fakeSocket();
    s.push("x");
    const life = lifetime(() => undefined);
    life.end();
    const got: unknown[] = [];
    await drain(framesWhile(s, life), got);
    expect(got).toEqual([]);
  });
});
