import { describe, expect, it, vi } from "vitest";

import {
  ACTIVITY_BROADCAST_MS,
  createSessionLock,
  learnLockSession,
  LOCK_SETTLE_MS,
  lockMessageOf,
  openLockChannel,
  type LockChannel,
  type LockMessage,
} from "../lock-store";

/*
 * Cross-tab lock: one fake "BroadcastChannel" bus joins several stores the way tabs of one origin
 * are joined. A lock (or unlock) in one tab reaches every other tab of the same session; only the
 * tab that locked tells the server; requests refused while locked are released by the unlock;
 * activity crosses tabs. ACA-2901: sign-out resets the store, a new session starts unlocked, the
 * page follows the server's "not locked", and another session's tabs are never locked.
 */

const S1 = "ses_one";
const S2 = "ses_two";

function bus() {
  const members = new Set<{ deliver: (data: unknown) => void }>();
  const sent: unknown[] = [];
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
        sent.push(m);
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
  return { channel, sent };
}

describe("session lock store (cross-tab)", () => {
  it("a lock in one tab locks every tab; only that tab tells the server", () => {
    const b = bus();
    const server = vi.fn();
    const a = createSessionLock({ channel: b.channel(), lockOnServer: server, sessionId: S1 });
    const c = createSessionLock({ channel: b.channel(), lockOnServer: server, sessionId: S1 });
    const d = createSessionLock({ channel: b.channel(), lockOnServer: server, sessionId: S1 });
    a.lock("manual");
    expect([a.locked(), c.locked(), d.locked()]).toEqual([true, true, true]);
    expect(server).toHaveBeenCalledTimes(1);
    expect(server).toHaveBeenCalledWith("manual");
  });

  it("an unlock in one tab unlocks every tab and releases the waiting requests", async () => {
    const b = bus();
    const a = createSessionLock({ channel: b.channel(), sessionId: S1 });
    const c = createSessionLock({ channel: b.channel(), sessionId: S1 });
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
    const store = createSessionLock({ channel, sessionId: S1 });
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
    const a = createSessionLock({ channel: b.channel(), now: () => t, sessionId: S1 });
    const c = createSessionLock({ channel: b.channel(), now: () => t, sessionId: S1 });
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
    const s = createSessionLock({ channel: ch, sessionId: S1 });
    s.markLocked();
    const waiting = s.waitForUnlock();
    s.dispose();
    expect(ch.closed).toBe(true);
    await expect(waiting).resolves.toBe(false);
  });

  it("ignores anything on the channel that is not a lock message of a session", () => {
    expect(lockMessageOf({ type: "lock", session: S1 })).toEqual({ type: "lock", session: S1 });
    expect(lockMessageOf({ type: "unlock", session: S1, extra: 1 })).toEqual({
      type: "unlock",
      session: S1,
    });
    expect(lockMessageOf({ type: "activity", at: 5, session: S1 })).toEqual({
      type: "activity",
      at: 5,
      session: S1,
    });
    expect(lockMessageOf({ type: "activity", at: "5", session: S1 })).toBeNull();
    expect(lockMessageOf({ type: "steal", session: S1 })).toBeNull();
    // An older page's message (no session) or an empty session is never acted on.
    expect(lockMessageOf({ type: "lock" })).toBeNull();
    expect(lockMessageOf({ type: "lock", session: "" })).toBeNull();
    expect(lockMessageOf({ type: "unlock", session: 7 })).toBeNull();
    expect(lockMessageOf("lock")).toBeNull();
    expect(lockMessageOf(null)).toBeNull();
  });
});

describe("session lock store follows the session (ACA-2901)", () => {
  it("sign-out resets the store: unlocked, no session, held requests given up", async () => {
    const heard = vi.fn();
    const s = createSessionLock({ sessionId: S1 });
    s.subscribe(heard);
    s.lock("idle");
    const held = s.waitForUnlock();
    s.reset();
    expect(s.locked()).toBe(false);
    expect(s.session()).toBeNull();
    // The old session's refused request is not sent again under whoever signs in next.
    await expect(held).resolves.toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("a reset store tells no other tab anything until it knows its new session", () => {
    const b = bus();
    const a = createSessionLock({ channel: b.channel(), sessionId: S1 });
    const c = createSessionLock({ channel: b.channel(), sessionId: S1 });
    a.reset();
    const before = b.sent.length;
    a.lock("manual");
    expect(b.sent).toHaveLength(before);
    expect(c.locked()).toBe(false);
  });

  it("a new session id starts unlocked, whatever the old session's lock was", async () => {
    const s = createSessionLock({ sessionId: S1 });
    s.lock("idle");
    const held = s.waitForUnlock();
    s.setSession(S2);
    expect(s.locked()).toBe(false);
    expect(s.session()).toBe(S2);
    await expect(held).resolves.toBe(false);
  });

  it("signing out then in again (the staging lockout) ends unlocked", () => {
    const s = createSessionLock({ sessionId: S1 });
    s.lock("idle");
    s.reset();
    s.setSession(S2);
    expect(s.locked()).toBe(false);
  });

  it("the same session id, or the first one learned, keeps the page as it is", () => {
    const s = createSessionLock({ sessionId: S1 });
    s.lock("manual");
    s.setSession(S1);
    expect(s.locked()).toBe(true);
    // A locked session read before its id arrived (a reload) stays locked when the id comes.
    const fresh = createSessionLock();
    fresh.followServer(true);
    fresh.setSession(S1);
    expect(fresh.locked()).toBe(true);
    expect(fresh.session()).toBe(S1);
  });

  it("setSession(null) is a reset", () => {
    const s = createSessionLock({ sessionId: S1 });
    s.markLocked();
    s.setSession(null);
    expect(s.locked()).toBe(false);
    expect(s.session()).toBeNull();
  });

  it("follows the server's locked:false once the lock has settled", () => {
    let t = 1_000_000;
    const s = createSessionLock({ sessionId: S1, now: () => t });
    s.markLocked();
    t += LOCK_SETTLE_MS;
    s.followServer(false);
    expect(s.locked()).toBe(false);
  });

  it("follows the server's locked:true at once", () => {
    const s = createSessionLock({ sessionId: S1 });
    s.followServer(true);
    expect(s.locked()).toBe(true);
  });

  it("does not reopen the page on a read that may predate its own lock", async () => {
    let t = 1_000_000;
    let landed: () => void = () => undefined;
    const server = vi.fn(
      () =>
        new Promise<void>((r) => {
          landed = r;
        }),
    );
    const s = createSessionLock({ sessionId: S1, now: () => t, lockOnServer: server });
    s.lock("idle");
    // Within the settle time: a stale "not locked" is not followed.
    s.followServer(false);
    expect(s.locked()).toBe(true);
    // Past it, but the lock is still on its way to the server: still not followed.
    t += LOCK_SETTLE_MS;
    s.followServer(false);
    expect(s.locked()).toBe(true);
    // The server has the lock now; a later "not locked" is the server's word.
    landed();
    await new Promise((r) => setTimeout(r, 0));
    s.followServer(false);
    expect(s.locked()).toBe(false);
  });

  it("following the server unlocks this tab only (each tab reads the server itself)", () => {
    const b = bus();
    let t = 1_000_000;
    const a = createSessionLock({ channel: b.channel(), sessionId: S1, now: () => t });
    const c = createSessionLock({ channel: b.channel(), sessionId: S1, now: () => t });
    a.markLocked();
    expect(c.locked()).toBe(true);
    t += LOCK_SETTLE_MS;
    a.followServer(false);
    expect(a.locked()).toBe(false);
    expect(c.locked()).toBe(true);
  });

  it("lock-channel messages carry the session id", () => {
    const b = bus();
    const a = createSessionLock({ channel: b.channel(), sessionId: S1 });
    a.lock("manual");
    a.markUnlocked();
    a.noteActivity(5);
    expect(b.sent).toEqual([
      { type: "lock", session: S1 },
      { type: "unlock", session: S1 },
      { type: "activity", at: 5, session: S1 },
    ]);
  });

  it("a tab of another session never locks, unlocks or delays this one", () => {
    const b = bus();
    const old = createSessionLock({ channel: b.channel(), sessionId: S1 });
    const fresh = createSessionLock({ channel: b.channel(), sessionId: S2 });
    const seen: number[] = [];
    fresh.onRemoteActivity((at) => seen.push(at));
    old.lock("idle");
    expect(old.locked()).toBe(true);
    expect(fresh.locked()).toBe(false);
    fresh.markLocked();
    old.markUnlocked();
    expect(fresh.locked()).toBe(true);
    old.noteActivity(1);
    expect(seen).toEqual([]);
  });

  it("a tab that does not know its session ignores every tab's messages", () => {
    const b = bus();
    const known = createSessionLock({ channel: b.channel(), sessionId: S1 });
    const unknown = createSessionLock({ channel: b.channel() });
    known.lock("manual");
    expect(unknown.locked()).toBe(false);
    // Once it learns the same session, it follows that session's tabs.
    unknown.setSession(S1);
    known.markUnlocked();
    known.lock("manual");
    expect(unknown.locked()).toBe(true);
  });
});

describe("learnLockSession (ACA-2901)", () => {
  it("names the session of a page that did not know it, keeping its lock", async () => {
    const store = createSessionLock();
    store.followServer(true);
    await learnLockSession(store, async () => ({ sessionId: S1 }));
    expect(store.session()).toBe(S1);
    expect(store.locked()).toBe(true);
  });

  it("never replaces a session the store already knows, and does not read again", async () => {
    const store = createSessionLock({ sessionId: S1 });
    const read = vi.fn(async () => ({ sessionId: S2 }));
    await learnLockSession(store, read);
    expect(read).not.toHaveBeenCalled();
    expect(store.session()).toBe(S1);
  });

  it("leaves the store as it is when there is no session or the read fails", async () => {
    const store = createSessionLock();
    await learnLockSession(store, async () => null);
    expect(store.session()).toBeNull();
    await learnLockSession(store, () => Promise.reject(new Error("offline")));
    expect(store.session()).toBeNull();
  });
});
