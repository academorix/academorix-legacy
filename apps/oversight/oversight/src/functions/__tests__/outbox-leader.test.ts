import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createLeader,
  createTabSignal,
  type ChannelLike,
  type LockManagerLike,
} from "../outbox-leader.function.ts";

/* The Web Locks queue and the broadcast channel, faked: no browser. */

/** An exclusive lock with a queue, as the browser has it; an abort takes a waiter out of the queue. */
function fakeLocks(): LockManagerLike {
  let held = false;
  const waiting: (() => void)[] = [];
  return {
    request(_name, { signal }, callback) {
      return new Promise((resolve, reject) => {
        const run = () => {
          held = true;
          callback().then(() => {
            held = false;
            waiting.shift()?.();
            resolve(undefined);
          });
        };
        if (!held) return run();
        const turn = () => run();
        waiting.push(turn);
        signal.addEventListener("abort", () => {
          const at = waiting.indexOf(turn);
          if (at >= 0) waiting.splice(at, 1);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    },
  };
}

const tick = () => new Promise((r) => setImmediate(r));

test("the first tab leads, the second waits, and takes over when the first stops", async () => {
  const locks = fakeLocks();
  const changes: string[] = [];
  const a = createLeader({ locks, name: "o1", onChange: (v) => changes.push(`a:${v}`) });
  const b = createLeader({ locks, name: "o1", onChange: (v) => changes.push(`b:${v}`) });
  a.start();
  b.start();
  await tick();
  assert.equal(a.isLeader(), true);
  assert.equal(b.isLeader(), false);
  a.stop();
  await tick();
  assert.equal(a.isLeader(), false);
  assert.equal(b.isLeader(), true);
  assert.deepEqual(changes, ["a:true", "a:false", "b:true"]);
});

test("a waiting tab that stops never leads", async () => {
  const locks = fakeLocks();
  const a = createLeader({ locks, name: "o1", onChange: () => undefined });
  const b = createLeader({ locks, name: "o1", onChange: () => undefined });
  a.start();
  b.start();
  await tick();
  b.stop();
  a.stop();
  await tick();
  assert.equal(b.isLeader(), false);
});

test("without Web Locks the tab always leads", () => {
  const l = createLeader({ locks: undefined, name: "o1", onChange: () => undefined });
  l.start();
  assert.equal(l.isLeader(), true);
});

function fakeChannel(): ChannelLike & { hear(): void; posted: unknown[]; closed: boolean } {
  const listeners = new Set<() => void>();
  return {
    posted: [],
    closed: false,
    postMessage(m) {
      this.posted.push(m);
    },
    close() {
      this.closed = true;
    },
    addEventListener: (_t, l) => void listeners.add(l),
    removeEventListener: (_t, l) => void listeners.delete(l),
    hear: () => listeners.forEach((l) => l()),
  };
}

test("a burst of messages is one refresh, and a closed signal hears nothing", () => {
  const channel = fakeChannel();
  const timers: (() => void)[] = [];
  let calls = 0;
  const signal = createTabSignal({
    channel,
    onChanged: () => (calls += 1),
    setTimer: (fn) => {
      timers.push(fn);
      return () => timers.splice(timers.indexOf(fn), 1);
    },
  });
  channel.hear();
  channel.hear();
  channel.hear();
  assert.equal(timers.length, 1);
  timers.shift()!();
  assert.equal(calls, 1);
  signal.notify();
  assert.deepEqual(channel.posted, ["changed"]);
  signal.close();
  channel.hear();
  assert.equal(timers.length, 0);
  assert.equal(channel.closed, true);
});

test("with no channel the signal does nothing", () => {
  const s = createTabSignal({ channel: undefined, onChanged: () => assert.fail("no") });
  s.notify();
  s.close();
});
