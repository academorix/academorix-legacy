import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  MAX_ATTEMPTS,
  SENT_KEEP_MS,
  applyGone,
  backoffMs,
  canRetry,
  countsOf,
  discardItem,
  enqueueDraft,
  markFailed,
  markInterrupted,
  markRetry,
  markSending,
  markSent,
  pickNext,
  purgeSent,
  retryAll,
  retryItem,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";

const subject = { academyId: "a1", academyName: { en: "Elite" } as never };
const NOW = 1_000_000;

let counter = 0;
function add(
  items: OutboxItem[],
  payload: OutboxPayload,
  more: Partial<OutboxDraft> = {},
): OutboxItem[] {
  counter += 1;
  const draft: OutboxDraft = {
    id: `i${counter}`,
    ownerId: "o1",
    inspectionId: "v1",
    key: `k${counter}`,
    subject,
    payload,
    ...more,
  };
  return enqueueDraft(items, draft, counter, NOW).items;
}

const answer = (itemId = "x"): OutboxPayload => ({ kind: "answer", itemId, answer: "met" });
const photo = (): OutboxPayload => ({
  kind: "photo",
  purpose: "visit_photo",
  name: "gate.jpg",
  type: "image/jpeg",
  size: 10,
  sha256: "ab",
});
const get = (items: readonly OutboxItem[], id: string) => items.find((i) => i.id === id)!;

test("items are numbered in the order they were made, with the device's own time", () => {
  counter = 0;
  let items = add([], { kind: "start" });
  items = add(items, answer());
  assert.deepEqual(
    items.map((i) => i.seq),
    [1, 2],
  );
  assert.equal(items[0]!.capturedAt, new Date(NOW).toISOString());
  assert.equal(items[0]!.state, "queued");
});

test("the same key is the same item: a replay after a reload adds nothing", () => {
  counter = 0;
  const items = add([], answer(), { key: "same" });
  const again = enqueueDraft(
    items,
    { id: "other", ownerId: "o1", inspectionId: "v1", key: "same", subject, payload: answer() },
    99,
    NOW + 5,
  );
  assert.equal(again.added, false);
  assert.equal(again.items.length, 1);
  assert.equal(again.item.id, items[0]!.id);
  // Another official's identical key is another item.
  const other = enqueueDraft(
    items,
    { id: "o2", ownerId: "o2", inspectionId: "v1", key: "same", subject, payload: answer() },
    100,
    NOW,
  );
  assert.equal(other.added, true);
});

test("a visit is one lane: nothing is tried before the earlier items of its visit are sent", () => {
  counter = 0;
  let items = add([], { kind: "start" });
  items = add(items, answer("a"));
  items = add(items, { kind: "close", signature: "signed" });
  const order: string[] = [];
  for (let n = 0; n < 3; n += 1) {
    const next = pickNext(items, NOW, "o1")!;
    order.push(next.kind);
    items = markSent(markSending(items, next.id), next.id, NOW);
  }
  assert.deepEqual(order, ["start", "answer", "close"]);
  assert.equal(pickNext(items, NOW, "o1"), null);
});

test("two visits do not hold each other up, and the lowest number goes first", () => {
  counter = 0;
  let items = add([], answer("a"), { inspectionId: "v1" });
  items = add(items, answer("b"), { inspectionId: "v2" });
  // v1's item waits for a retry: v2's is tried meanwhile.
  items = markRetry(markSending(items, "i1"), "i1", NOW, { reason: "unavailable" }, () => 0);
  assert.equal(get(items, "i1").state, "queued");
  assert.ok(get(items, "i1").nextAttemptAt > NOW);
  assert.equal(pickNext(items, NOW, "o1")!.id, "i2");
  // Later, v1 is due again and goes first.
  assert.equal(pickNext(items, get(items, "i1").nextAttemptAt, "o1")!.id, "i1");
});

test("only the signed-in official's own items are tried", () => {
  counter = 0;
  const items = add([], answer(), { ownerId: "someone-else" });
  assert.equal(pickNext(items, NOW, "o1"), null);
  assert.ok(pickNext(items, NOW, "someone-else"));
});

test("a failed item holds back the later items of its visit, and retrying it frees them", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, answer("b"));
  items = add(items, answer("c"), { inspectionId: "v2" });
  items = markFailed(markSending(items, "i1"), "i1", { reason: "invalid" });
  assert.equal(get(items, "i1").state, "failed");
  assert.equal(get(items, "i2").state, "blocked");
  assert.equal(get(items, "i2").blockedBy, "earlier_failed");
  // The other visit is not held.
  assert.equal(pickNext(items, NOW, "o1")!.id, "i3");
  items = retryItem(items, "i1");
  assert.equal(get(items, "i1").state, "queued");
  assert.equal(get(items, "i2").state, "queued");
  assert.equal(pickNext(items, NOW, "o1")!.id, "i1");
});

test("discarding a failed item frees the rest, and is the only way a failed item goes", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, answer("b"));
  items = markFailed(markSending(items, "i1"), "i1", { reason: "invalid" });
  // Nothing the engine does on its own removes it: a purge of sent items leaves it.
  items = purgeSent(items, NOW + 10 * SENT_KEEP_MS);
  assert.equal(items.length, 2);
  items = discardItem(items, "i1");
  assert.deepEqual(
    items.map((i) => i.id),
    ["i2"],
  );
  assert.equal(get(items, "i2").state, "queued");
});

test("a photo goes first, then its parent; a refused photo is kept and the parent goes without it", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, photo(), { parentId: "i1" });
  items = add(items, photo(), { parentId: "i1" });
  const first = pickNext(items, NOW, "o1")!;
  assert.equal(first.id, "i2");
  items = markSent(markSending(items, "i2"), "i2", NOW, {
    payload: {
      ...(get(items, "i2").payload as Extract<OutboxPayload, { kind: "photo" }>),
      fileId: "f1",
    },
  });
  const second = pickNext(items, NOW, "o1")!;
  assert.equal(second.id, "i3");
  items = markFailed(markSending(items, "i3"), "i3", { reason: "photo_refused" });
  // The refusal is the photo's own: the parent is next, the photo stays as a failed item.
  assert.equal(pickNext(items, NOW, "o1")!.id, "i1");
  assert.equal(get(items, "i3").state, "failed");
  assert.equal(canRetry(get(items, "i3")), false);
  assert.equal(countsOf(items).attention, 1);
});

test("a photo whose bytes are gone fails alone: nothing to retry, and its item goes without it", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, photo(), { parentId: "i1" });
  items = markFailed(markSending(items, "i2"), "i2", { reason: "photo_missing" });
  assert.equal(canRetry(get(items, "i2")), false);
  assert.equal(pickNext(items, NOW, "o1")!.id, "i1");
  assert.notEqual(get(items, "i1").blockedBy, "photo_failed");
});

test("an answer keeps the photos it was made with", () => {
  counter = 0;
  const items = add([], {
    kind: "answer",
    itemId: "a",
    answer: "met",
    keep: { fileIds: ["f1"], names: ["old.jpg"] },
  });
  assert.deepEqual((items[0]!.payload as { keep?: unknown }).keep, {
    fileIds: ["f1"],
    names: ["old.jpg"],
  });
});

test("a photo that failed for another reason holds its parent until it is retried", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, photo(), { parentId: "i1" });
  items = markFailed(markSending(items, "i2"), "i2", { reason: "gave_up" });
  assert.equal(get(items, "i1").state, "blocked");
  assert.equal(get(items, "i1").blockedBy, "photo_failed");
  assert.equal(pickNext(items, NOW, "o1"), null);
  items = retryItem(items, "i2");
  assert.equal(get(items, "i1").state, "queued");
  assert.equal(pickNext(items, NOW, "o1")!.id, "i2");
});

test("what is queued after a sent close is blocked: not sent, the visit is closed", () => {
  counter = 0;
  let items = add([], { kind: "close", signature: "signed" });
  items = markSent(markSending(items, "i1"), "i1", NOW);
  items = add(items, answer("late"));
  assert.equal(get(items, "i2").state, "blocked");
  assert.equal(get(items, "i2").blockedBy, "visit_closed");
  assert.equal(pickNext(items, NOW, "o1"), null);
  // It is kept (the person sees it), not dropped.
  assert.equal(
    purgeSent(items, NOW + 10 * SENT_KEEP_MS).some((i) => i.id === "i2"),
    true,
  );
});

test("a visit the sync says is cancelled or given away keeps its unsent items, blocked", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, answer("b"), { inspectionId: "v2" });
  items = applyGone(items, new Set(["v1"]));
  assert.equal(get(items, "i1").state, "blocked");
  assert.equal(get(items, "i1").blockedBy, "visit_gone");
  assert.equal(get(items, "i2").state, "queued");
  assert.equal(pickNext(items, NOW, "o1")!.id, "i2");
  // Settling again does not free it by itself.
  items = retryAll(items);
  assert.equal(get(items, "i1").blockedBy, "visit_gone");
});

test("a try that did not get through waits twice as long each time, with jitter, up to a cap", () => {
  assert.equal(
    backoffMs(1, () => 0),
    BACKOFF_BASE_MS / 2,
  );
  assert.equal(
    backoffMs(1, () => 1),
    BACKOFF_BASE_MS,
  );
  assert.equal(
    backoffMs(2, () => 1),
    BACKOFF_BASE_MS * 2,
  );
  assert.equal(
    backoffMs(3, () => 1),
    BACKOFF_BASE_MS * 4,
  );
  assert.equal(
    backoffMs(30, () => 1),
    BACKOFF_MAX_MS,
  );
  assert.ok(backoffMs(30, () => 0) >= BACKOFF_MAX_MS / 2);
  // The server's own wait is never shortened.
  assert.equal(
    backoffMs(1, () => 0, 90),
    90_000,
  );
});

test("after the last try the item fails with gave_up and stays", () => {
  counter = 0;
  let items = add([], answer("a"));
  for (let n = 1; n <= MAX_ATTEMPTS; n += 1) {
    items = markSending(items, "i1");
    items = markRetry(items, "i1", NOW, { reason: "unavailable" }, () => 0);
    if (n < MAX_ATTEMPTS) assert.equal(get(items, "i1").state, "queued");
  }
  assert.equal(get(items, "i1").state, "failed");
  assert.equal(get(items, "i1").reason, "gave_up");
  assert.equal(canRetry(get(items, "i1")), true);
  items = retryItem(items, "i1");
  assert.equal(get(items, "i1").attempts, 0);
  assert.equal(get(items, "i1").state, "queued");
});

test("an interrupted try (no network, a session that ended) spends nothing", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = markSending(items, "i1");
  assert.equal(get(items, "i1").attempts, 1);
  items = markInterrupted(items, "i1");
  assert.equal(get(items, "i1").attempts, 0);
  assert.equal(get(items, "i1").state, "queued");
});

test("sent items are forgotten after a day, with their photos; nothing unsent is", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, photo(), { parentId: "i1" });
  items = add(items, answer("b"), { inspectionId: "v2" });
  items = markSent(markSending(items, "i2"), "i2", NOW);
  items = markSent(markSending(items, "i1"), "i1", NOW);
  assert.equal(purgeSent(items, NOW + SENT_KEEP_MS - 1).length, 3);
  const later = purgeSent(items, NOW + SENT_KEEP_MS + 1);
  assert.deepEqual(
    later.map((i) => i.id),
    ["i3"],
  );
});

test("the counts say what waits, what needs a look and what is done", () => {
  counter = 0;
  let items = add([], answer("a"));
  items = add(items, answer("b"));
  items = add(items, answer("c"), { inspectionId: "v2" });
  items = markFailed(markSending(items, "i1"), "i1", { reason: "invalid" });
  items = markSent(markSending(items, "i3"), "i3", NOW);
  const counts = countsOf(items);
  assert.equal(counts.failed, 1);
  assert.equal(counts.blocked, 1);
  assert.equal(counts.sent, 1);
  assert.equal(counts.unsent, 2);
  assert.equal(counts.attention, 2);
});
