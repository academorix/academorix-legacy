/**
 * held-replies-model.ts (ACA-2889 follow-up): when the messages screen shows "N replies arrived
 * while messaging was off", what it links, and that a dismissal lasts until the next reopening.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  HELD_NOTICE_LINKS,
  heldNoticeId,
  heldRepliesView,
  type HeldRepliesAnswer,
} from "../held-replies-model.ts";

const T = "2026-12-01T09:00:00.000Z";
const thread = (i: number, count = 1) => ({ threadId: `thr_${i}`, subject: `Subject ${i}`, count });
const answer = (over: Partial<HeldRepliesAnswer> = {}): HeldRepliesAnswer => ({
  count: 3,
  threads: [thread(1, 2), thread(2)],
  replayedAt: T,
  ...over,
});
const never = () => false;

test("shows the server's count and links each conversation", () => {
  assert.deepEqual(heldRepliesView(answer(), never), {
    id: `messaging.held-replies:${T}`,
    count: 3,
    links: [thread(1, 2), thread(2)],
    more: 0,
  });
});

test("nothing to show: no answer yet, a count of 0, or no replay time", () => {
  assert.equal(heldRepliesView(undefined, never), null);
  assert.equal(heldRepliesView(answer({ count: 0, threads: [] }), never), null);
  assert.equal(heldRepliesView(answer({ replayedAt: null }), never), null);
});

test("dismissed for this reopening: hidden; a later reopening shows again", () => {
  const dismissed = new Set([heldNoticeId(T)]);
  assert.equal(
    heldRepliesView(answer(), (id) => dismissed.has(id)),
    null,
  );
  const next = "2026-12-03T09:00:00.000Z";
  assert.equal(heldRepliesView(answer({ replayedAt: next }), (id) => dismissed.has(id))?.count, 3);
});

test("links at most five conversations and says how many more", () => {
  const threads = Array.from({ length: 8 }, (_, i) => thread(i));
  const v = heldRepliesView(answer({ count: 8, threads }), never);
  assert.equal(HELD_NOTICE_LINKS, 5);
  assert.equal(v?.links.length, 5);
  assert.equal(v?.more, 3);
  assert.deepEqual(
    v?.links.map((l) => l.threadId),
    ["thr_0", "thr_1", "thr_2", "thr_3", "thr_4"],
  );
});

test("the dismissal id fits the settings' 120-character limit", () => {
  assert.ok(heldNoticeId(T).length <= 120);
});
