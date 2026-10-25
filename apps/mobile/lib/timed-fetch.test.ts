import { describe, expect, it, vi } from "vitest";

import { RequestTimeoutError, timedFetch } from "./timed-fetch";

/** A fetch that never answers until aborted. */
const hanging: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
  });

describe("timedFetch", () => {
  it("fails a stuck read with a timeout error", async () => {
    vi.useFakeTimers();
    const pending = timedFetch(hanging, 1000)("https://api/x").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toBeInstanceOf(RequestTimeoutError);
    vi.useRealTimers();
  });

  it("passes a write through without a deadline", async () => {
    const inner = vi.fn<typeof fetch>(async () => new Response("ok"));
    await timedFetch(inner, 1)("https://api/x", { method: "POST" });
    expect(inner.mock.calls[0]?.[1]?.signal).toBeUndefined();
  });

  it("keeps the caller's own abort", async () => {
    const outer = new AbortController();
    const pending = timedFetch(hanging, 60_000)("https://api/x", { signal: outer.signal });
    outer.abort();
    await expect(pending).rejects.toThrow("Aborted");
  });
});
