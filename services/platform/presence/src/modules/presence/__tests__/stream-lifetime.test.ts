/**
 * @file `presence` closes after 30 minutes (ACA-2769, main hotfix #1134 twin): a removed member
 * stops seeing who views a record within the window. Pure: fake time, an in-memory socket;
 * Encore's `api`, the caller, the name lookup and the hub are mocks, so the handler itself runs.
 * Ported from main's `services/platform/presence/stream-lifetime.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSocket } from "../../../../../service-kit/realtime/fake-socket";
import { MAX_LIFETIME_MS } from "../../../../../service-kit/realtime/lifetime";
import { presence } from "../actions/stream.action";

const hub = vi.hoisted(() => ({
  open: vi.fn((_conn: unknown) => undefined),
  handle: vi.fn(async (_id: string, _m: unknown) => undefined),
  close: vi.fn(async (_id: string) => undefined),
}));

vi.mock("encore.dev/api", () => ({
  api: { streamInOut: (_opts: unknown, handler: unknown) => handler },
}));
vi.mock("#lib/authz", () => ({
  tenantCaller: () => ({ tenantID: "ten_1", userID: "usr_1" }),
}));
vi.mock("#lib/realtime/relay", () => ({
  safeSend: (f: () => unknown) => {
    try {
      f();
    } catch {
      // closed
    }
  },
}));
vi.mock("../listeners/fanout.listener", () => ({ hub }));
vi.mock("../functions/caller-name", () => ({ callerName: async () => "Coach" }));

const run = presence as unknown as (stream: unknown) => Promise<void>;

beforeEach(() => {
  vi.useFakeTimers();
  hub.open.mockReset().mockReturnValue(undefined);
  hub.handle.mockClear();
  hub.close.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("presence lifetime cap", () => {
  it("works normally before 30 minutes", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    s.push({ t: "heartbeat" });
    await vi.advanceTimersByTimeAsync(0);
    expect(hub.handle).toHaveBeenCalledWith(expect.any(String), { t: "heartbeat" });
    expect(s.closes).toBe(0);
    s.clientClose();
    await done;
  });

  it("closes at 30 minutes, leaves the hub, and takes no frame after", async () => {
    const s = fakeSocket({ deaf: true });
    const done = run(s);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    await done;
    expect(s.closes).toBe(1);
    expect(hub.close).toHaveBeenCalledTimes(1);
    s.push({ t: "heartbeat" });
    await vi.advanceTimersByTimeAsync(0);
    expect(hub.handle).not.toHaveBeenCalled();
  });

  it("clears the timer when the client closes first", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(1_000);
    s.clientClose();
    await done;
    expect(hub.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(0);
  });

  it("a failed open leaves no timer", async () => {
    hub.open.mockImplementationOnce(() => {
      throw new Error("no room");
    });
    await expect(run(fakeSocket())).rejects.toThrow("no room");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an errored stream leaves the hub and no timer", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(1_000);
    s.clientError(new Error("connection reset"));
    await done;
    expect(hub.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(0);
  });
});
