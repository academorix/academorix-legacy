import { describe, expect, it, vi } from "vitest";

import {
  ACTIVITY_BROADCAST_MS,
  createSessionLock,
  lockMessageOf,
  openLockChannel,
  type LockChannel,
  type LockMessage,
} from "../lock-store";

/*
 * Cross-tab lock: one fake "BroadcastChannel" bus joins several stores the way tabs of one origin
 * are joined. A lock (or unlock) in one tab reaches every other; only the tab that locked tells the
 * server; requests refused while locked are released by the unlock; activity crosses tabs.
 */

function bus() {
  const members = new Set<{ deliver: (data: unknown) => void }>();
  const channel = (): LockChannel & { closed: boolean } => {
    const listeners = new Set<(e: { data: unknown }) => void>();
    const me = {
      deliver: (data: unknown) => {
        for (const l of listeners) l({ data });
      },
    };
    members.add(me);
    return {
      closed: false,
      postMessage(m: LockMessage) {
        // Like BroadcastChannel: every OTHER member gets it, asynchronously in real life.
        for (const other of members) if (other !== me) other.deliver(m);
      },
      addEventListener: (_t, l) => {
        listeners.add(l);
      },
      removeEventListener: (_t, l) => {
        listeners.delete(l);
      },
      close() {
        this.closed = true;
        members.delete(me);
      },
    };
  };
  return { channel };
}

describe("session lock store (cross-tab)", () => {
  it("a lock in one tab locks every tab; only that tab tells the server", () => {
    const b = bus();
    const server = vi.fn();
    const a = createSessionLock({ channel: b.channel(), lockOnServer: server });
    const c = createSessionLock({ channel: b.channel(), lockOnServer: server });
    const d = createSessionLock({ channel: b.channel(), lockOnServer: server });
    a.lock("manual");
    expect([a.locked(), c.locked(), d.locked()]).toEqual([true, true, true]);
    expect(server).toHaveBeenCalledTimes(1);
    expect(server).toHaveBeenCalledWith("manual");
  });

  it("an unlock in one tab unlocks every tab and releases the waiting requests", async () => {
    const b = bus();
    const a = createSessionLock({ channel: b.channel() });
    const c = createSessionLock({ channel: b.channel() });
    a.markLocked();
    expect(c.locked()).toBe(true);
    const waiting = c.waitForUnlock();
    a.markUnlocked();
    expect(a.locked()).toBe(false);
    expect(c.locked()).toBe(false);
    await expect(waiting).resolves.toBe(true);
  });

  it("subscribers hear each change once", () => {
    const s = createSessionLock();
    const heard = vi.fn();
    const stop = s.subscribe(heard);
    s.lock("idle");
    s.lock("idle");
    s.markLocked();
    s.markUnlocked();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    s.lock("manual");
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("a failing server call leaves the page locked (the safe side)", async () => {
    const s = createSessionLock({ lockOnServer: () => Promise.reject(new Error("offline")) });
    s.lock("manual");
    await Promise.resolve();
    expect(s.locked()).toBe(true);
    const throwing = createSessionLock({
      lockOnServer: () => {
        throw new Error("boom");
      },
    });
    throwing.lock("manual");
    expect(throwing.locked()).toBe(true);
  });

  it("the app binds the server call later (its mutation hook) and may unbind it", () => {
    const s = createSessionLock();
    const server = vi.fn();
    s.bindServer(server);
    s.lock("idle");
    expect(server).toHaveBeenCalledWith("idle");
    s.markUnlocked();
    s.bindServer(null);
    s.lock("manual");
    expect(server).toHaveBeenCalledTimes(1);
    expect(s.locked()).toBe(true);
  });

  it("the real channel never keeps a test process alive (it is unref'd outside a browser)", () => {
    const channel = openLockChannel("academorix-session-lock-test");
    expect(channel).not.toBeNull();
    const store = createSessionLock({ channel });
    store.lock("manual");
    expect(store.locked()).toBe(true);
    store.dispose();
  });

  it("works with no channel at all (a browser without BroadcastChannel)", () => {
    const s = createSessionLock({ channel: null });
    s.lock("manual");
    expect(s.locked()).toBe(true);
    s.markUnlocked();
    expect(s.locked()).toBe(false);
  });

  it("activity crosses tabs, throttled, and not while locked", () => {
    const b = bus();
    let t = 1_000_000;
    const a = createSessionLock({ channel: b.channel(), now: () => t });
    const c = createSessionLock({ channel: b.channel(), now: () => t });
    const seen: number[] = [];
    c.onRemoteActivity((at) => seen.push(at));
    a.noteActivity();
    a.noteActivity(t + 1_000);
    expect(seen).toEqual([1_000_000]);
    t += ACTIVITY_BROADCAST_MS;
    a.noteActivity();
    expect(seen).toEqual([1_000_000, 1_000_000 + ACTIVITY_BROADCAST_MS]);
    a.lock("manual");
    a.noteActivity(t + ACTIVITY_BROADCAST_MS * 2);
    expect(seen).toHaveLength(2);
  });

  it("dispose closes the channel and gives up the waiting requests", async () => {
    const b = bus();
    const ch = b.channel();
    const s = createSessionLock({ channel: ch });
    s.markLocked();
    const waiting = s.waitForUnlock();
    s.dispose();
    expect(ch.closed).toBe(true);
    await expect(waiting).resolves.toBe(false);
  });

  it("ignores anything on the channel that is not a lock message", () => {
    expect(lockMessageOf({ type: "lock" })).toEqual({ type: "lock" });
    expect(lockMessageOf({ type: "unlock", extra: 1 })).toEqual({ type: "unlock" });
    expect(lockMessageOf({ type: "activity", at: 5 })).toEqual({ type: "activity", at: 5 });
    expect(lockMessageOf({ type: "activity", at: "5" })).toBeNull();
    expect(lockMessageOf({ type: "steal" })).toBeNull();
    expect(lockMessageOf("lock")).toBeNull();
    expect(lockMessageOf(null)).toBeNull();
  });
});
