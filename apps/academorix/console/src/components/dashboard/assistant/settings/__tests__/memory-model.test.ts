import assert from "node:assert/strict";
import test from "node:test";

import { autonomyLevel, summariseThreads } from "../memory-model.ts";

const th = (id: string, at: string, n: number) =>
  ({ id, title: id, updatedAt: at, lastMessageAt: at, messageCount: n }) as never;

test("summariseThreads counts and finds the latest", () => {
  const s = summariseThreads([th("a", "2026-11-01", 2), th("b", "2026-11-05", 3)], "x");
  assert.deepEqual(s, { count: 2, maybeMore: true, messages: 5, lastAt: "2026-11-05" });
  assert.equal(summariseThreads([], null).lastAt, null);
});

test("autonomyLevel", () => {
  const all = { chat: true, studio: true } as never;
  assert.equal(autonomyLevel(all).level, "full");
  assert.equal(autonomyLevel({ chat: true, studio: false } as never).level, "limited");
  assert.equal(autonomyLevel({ chat: false } as never).level, "paused");
});
