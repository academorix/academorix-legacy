/**
 * @file `studioSync` closes after 30 minutes (ACA-2769, main hotfix #1134 twin). On the Window B layout
 * the cap and the identity revocation check come from the sync-socket guard; identity answers
 * "live" here, so only the lifetime decides. Pure: fake time, an in-memory socket; Encore's `api`,
 * the clients, the caller and the hub are mocks, so the handler itself runs. Ported from main's
 * `services/coaching/studio-sync/stream-lifetime.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSocket } from "../../../../../../platform/service-kit/realtime/fake-socket";
import { MAX_LIFETIME_MS } from "../../../../../../platform/service-kit/realtime/lifetime";
import { studioSync } from "../actions/stream.action";

const hub = vi.hoisted(() => ({
  open: vi.fn(async (_conn: unknown, _boardId: string) => true),
  handle: vi.fn(async (_conn: unknown, _boardId: string, _m: unknown) => undefined),
  close: vi.fn(async (_conn: unknown, _boardId: string) => undefined),
}));

vi.mock("encore.dev/api", () => ({
  api: { streamInOut: (_opts: unknown, handler: unknown) => handler },
}));
vi.mock("~encore/clients", () => ({
  identity: { connectionLive: async () => ({ verdict: "live" }) },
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
vi.mock("../functions/gate.function", () => ({
  gate: { requireModule: async () => undefined },
}));

const sync = studioSync as unknown as (h: { boardId: string }, stream: unknown) => Promise<void>;
const run = (stream: unknown) => sync({ boardId: "brd_1" }, stream);

beforeEach(() => {
  vi.useFakeTimers();
  hub.open.mockClear().mockResolvedValue(true);
  hub.handle.mockClear();
  hub.close.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("studioSync lifetime cap", () => {
  it("works normally before 30 minutes", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    s.push({ t: "heartbeat" });
    await vi.advanceTimersByTimeAsync(0);
    expect(hub.handle).toHaveBeenCalledWith(expect.anything(), "brd_1", { t: "heartbeat" });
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

  it("a refused admission closes once and leaves no timer", async () => {
    hub.open.mockResolvedValueOnce(false);
    const s = fakeSocket();
    await run(s);
    expect(s.closes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an admission still pending at 30 minutes is closed, then left", async () => {
    let admit: (ok: boolean) => void = () => undefined;
    hub.open.mockReturnValueOnce(new Promise<boolean>((resolve) => (admit = resolve)));
    const s = fakeSocket({ deaf: true });
    const done = run(s);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(1);
    admit(true);
    await done;
    expect(hub.handle).not.toHaveBeenCalled();
    expect(hub.close).toHaveBeenCalledTimes(1);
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

  it("an admission that fails leaves no timer", async () => {
    hub.open.mockRejectedValueOnce(new Error("admission unavailable"));
    await expect(run(fakeSocket())).rejects.toThrow("admission unavailable");
    expect(vi.getTimerCount()).toBe(0);
  });
});
