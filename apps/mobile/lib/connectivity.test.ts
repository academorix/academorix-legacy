import { onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROBE_MS, probeNow, trackedFetch } from "./connectivity";

/*
 * CXF-008: the online state follows the API's answers (no NetInfo in the binary).
 */

afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

describe("trackedFetch", () => {
  it("no answer → offline; the probe brings it back online", async () => {
    vi.useFakeTimers();
    let down = true;
    const inner = vi.fn((async () => {
      if (down) throw new TypeError("Network request failed");
      return new Response(null, { status: 404 });
    }) as typeof fetch);
    const f = trackedFetch(inner, "https://api.test");

    await expect(f("https://api.test/x")).rejects.toThrow(TypeError);
    expect(onlineManager.isOnline()).toBe(false);

    down = false;
    await vi.advanceTimersByTimeAsync(PROBE_MS);
    expect(inner).toHaveBeenLastCalledWith("https://api.test", { method: "HEAD" });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it("an HTTP error or a timeout abort is an answer, not offline", async () => {
    const err = vi.fn((async () => new Response(null, { status: 500 })) as typeof fetch);
    await trackedFetch(err, "https://api.test")("https://api.test/x");
    expect(onlineManager.isOnline()).toBe(true);

    const abort = Object.assign(new TypeError("aborted"), { name: "AbortError" });
    const aborted = vi.fn((async () => {
      throw abort;
    }) as typeof fetch);
    await expect(trackedFetch(aborted, "https://api.test")("https://api.test/x")).rejects.toBe(
      abort,
    );
    expect(onlineManager.isOnline()).toBe(true);
  });

  it("probeNow re-checks at once when offline (app back in the foreground)", async () => {
    let down = true;
    const inner = vi.fn((async () => {
      if (down) throw new TypeError("Network request failed");
      return new Response(null, { status: 200 });
    }) as typeof fetch);
    const f = trackedFetch(inner, "https://api.test");
    await f("https://api.test/x").catch(() => undefined);
    expect(onlineManager.isOnline()).toBe(false);
    down = false;
    probeNow();
    await vi.waitFor(() => expect(onlineManager.isOnline()).toBe(true));
  });
});
