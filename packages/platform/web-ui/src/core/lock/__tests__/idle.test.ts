import { describe, expect, it, vi } from "vitest";

import {
  IDLE_CHECK_MS,
  idleExpired,
  isLockShortcut,
  OPS_IDLE_LOCK_MINUTES,
  watchIdle,
  type IdleWatchDeps,
} from "../idle";

/*
 * The idle lock's timer with a fake clock, fake timers and a fake event source: it locks once
 * the limit passes with no activity here or in another tab, waits while anyone is active, checks
 * at once when a sleeping laptop wakes, and stops cleanly.
 */

function fakes(start = 0) {
  let now = start;
  let activity: (() => void) | null = null;
  let visible: (() => void) | null = null;
  let tick: (() => void) | null = null;
  const deps: IdleWatchDeps = {
    now: () => now,
    listen: (fn) => {
      activity = fn;
      return () => {
        activity = null;
      };
    },
    onVisible: (fn) => {
      visible = fn;
      return () => {
        visible = null;
      };
    },
    setInterval: (fn, ms) => {
      expect(ms).toBe(IDLE_CHECK_MS);
      tick = fn;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  };
  return {
    deps,
    advance(ms: number) {
      // The interval fires every IDLE_CHECK_MS while time passes.
      for (let t = 0; t < ms; t += IDLE_CHECK_MS) {
        now += Math.min(IDLE_CHECK_MS, ms - t);
        tick?.();
      }
    },
    jump(ms: number) {
      now += ms; // a laptop asleep: no interval ran
    },
    act: () => activity?.(),
    wake: () => visible?.(),
    stopped: () => tick === null && activity === null && visible === null,
  };
}

describe("idle lock timer", () => {
  it("Ops locks after 10 minutes without activity, once", () => {
    expect(OPS_IDLE_LOCK_MINUTES).toBe(10);
    const f = fakes();
    const onIdle = vi.fn();
    watchIdle({ minutes: 10, onIdle }, f.deps);
    f.advance(9 * 60_000 + 45_000);
    expect(onIdle).not.toHaveBeenCalled();
    f.advance(15_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
    f.advance(10 * 60_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("activity here resets the clock and is passed on to the other tabs", () => {
    const f = fakes();
    const onIdle = vi.fn();
    const noted: number[] = [];
    watchIdle({ minutes: 15, onIdle, noteActivity: (at) => noted.push(at) }, f.deps);
    f.advance(14 * 60_000);
    f.act();
    expect(noted).toEqual([14 * 60_000]);
    f.advance(14 * 60_000);
    expect(onIdle).not.toHaveBeenCalled();
    f.advance(60_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("activity in another tab keeps this tab awake", () => {
    const f = fakes();
    const onIdle = vi.fn();
    const remote: { fn: ((at: number) => void) | null } = { fn: null };
    watchIdle(
      {
        minutes: 15,
        onIdle,
        remoteActivity: (l) => {
          remote.fn = l;
          return () => {
            remote.fn = null;
          };
        },
      },
      f.deps,
    );
    f.advance(10 * 60_000);
    remote.fn?.(10 * 60_000);
    f.advance(10 * 60_000);
    expect(onIdle).not.toHaveBeenCalled();
    // An older time from another tab never moves the clock back.
    remote.fn?.(60_000);
    f.advance(5 * 60_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("a laptop that slept locks as soon as the page is seen again", () => {
    const f = fakes();
    const onIdle = vi.fn();
    watchIdle({ minutes: 15, onIdle }, f.deps);
    f.jump(3 * 3_600_000);
    expect(onIdle).not.toHaveBeenCalled();
    f.wake();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("stops listening and ticking when stopped", () => {
    const f = fakes();
    const stop = watchIdle({ minutes: 15, onIdle: () => undefined }, f.deps);
    stop();
    expect(f.stopped()).toBe(true);
  });

  it("an unusable limit reads as the console's 15 minutes", () => {
    expect(idleExpired(0, 14 * 60_000, Number.NaN)).toBe(false);
    expect(idleExpired(0, 15 * 60_000, 0)).toBe(true);
    expect(idleExpired(0, 10 * 60_000, 10)).toBe(true);
  });
});

describe("the lock shortcut", () => {
  const k = (key: string, m: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }>) => ({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...m,
  });
  it("is ⌘L or Ctrl+L, with or without Shift", () => {
    expect(isLockShortcut(k("l", { metaKey: true }))).toBe(true);
    expect(isLockShortcut(k("l", { ctrlKey: true }))).toBe(true);
    expect(isLockShortcut(k("L", { ctrlKey: true }))).toBe(true);
  });
  it("is not a bare L, an Alt chord or another letter", () => {
    expect(isLockShortcut(k("l", {}))).toBe(false);
    expect(isLockShortcut(k("l", { metaKey: true, altKey: true }))).toBe(false);
    expect(isLockShortcut(k("k", { metaKey: true }))).toBe(false);
  });
});
