import { describe, expect, it, vi } from "vitest";

import { messagingKeys, createMessageNudgeBatcher, messageNudgeKeys } from "./messaging";

const prefixes = (prefix: readonly unknown[], key: readonly unknown[]) =>
  prefix.every((p, i) => JSON.stringify(p) === JSON.stringify(key[i]));
const hits = (keys: readonly (readonly unknown[])[], key: readonly unknown[]) =>
  keys.some((k) => prefixes(k, key));

describe("messageNudgeKeys", () => {
  it("refreshes every inbox list, the named threads and the notification badge", () => {
    const keys = messageNudgeKeys(["thr_1", "thr_1", "thr_2"]);
    expect(hits(keys, messagingKeys.inbox("mine", "all", ""))).toBe(true);
    expect(hits(keys, messagingKeys.inbox("oversight", "unread", "x"))).toBe(true);
    expect(hits(keys, messagingKeys.thread("thr_1"))).toBe(true);
    expect(hits(keys, messagingKeys.thread("thr_2"))).toBe(true);
    expect(hits(keys, messagingKeys.thread("thr_3"))).toBe(false);
    expect(hits(keys, messagingKeys.contacts(""))).toBe(false);
    expect(hits(keys, ["notifications", "inbox"])).toBe(true);
    expect(keys.filter((k) => k[1] === "thread")).toHaveLength(2);
  });
});

describe("createMessageNudgeBatcher", () => {
  function timers() {
    let t = 0;
    let pending: { at: number; fn: () => void } | null = null;
    return {
      setTimer: (fn: () => void, ms: number) => (pending = { at: t + ms, fn }),
      clearTimer: () => (pending = null),
      now: () => t,
      advance(ms: number) {
        t += ms;
        if (pending && pending.at <= t) {
          const p = pending;
          pending = null;
          p.fn();
        }
      },
    };
  }

  it("coalesces a burst into one refresh", () => {
    const tm = timers();
    const flush = vi.fn();
    const b = createMessageNudgeBatcher({ flush, ...tm });
    b.add("thr_1");
    tm.advance(100);
    b.add("thr_2");
    tm.advance(299);
    expect(flush).not.toHaveBeenCalled();
    tm.advance(1);
    expect(flush).toHaveBeenCalledTimes(1);
    const keys = flush.mock.calls[0]![0] as string[][];
    expect(hits(keys, messagingKeys.thread("thr_1"))).toBe(true);
    expect(hits(keys, messagingKeys.thread("thr_2"))).toBe(true);
  });

  it("never holds a refresh back past the max wait", () => {
    const tm = timers();
    const flush = vi.fn();
    const b = createMessageNudgeBatcher({ flush, delayMs: 300, maxWaitMs: 1_000, ...tm });
    for (let i = 0; i < 10; i++) {
      b.add(`thr_${i}`);
      tm.advance(200);
    }
    expect(flush).toHaveBeenCalled();
  });

  it("a reconnect refreshes every messages query; dispose drops what is pending", () => {
    const tm = timers();
    const flush = vi.fn();
    const b = createMessageNudgeBatcher({ flush, ...tm });
    b.addAll();
    tm.advance(300);
    expect(flush).toHaveBeenCalledWith([["messages"], ["notifications"]]);
    b.add("thr_1");
    b.dispose();
    tm.advance(1_000);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
