import assert from "node:assert/strict";
import { test } from "node:test";

import {
  enqueueDraft,
  markFailed,
  markRetry,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";
import { groupOf, listGroup, reasonWordOf, stateTone } from "../outbox-words.function.ts";

const subject = { academyId: "a1", academyName: { en: "Elite" } as never };
let n = 0;
function add(items: OutboxItem[], payload: OutboxPayload, more: object = {}) {
  n += 1;
  return enqueueDraft(
    items,
    { id: `i${n}`, ownerId: "o", inspectionId: "v1", key: `k${n}`, subject, payload, ...more },
    n,
    1000,
  ).items;
}

test("a failed item says why in one word; an unknown reason is still said", () => {
  let items = add([], { kind: "close", signature: "signed" });
  items = markFailed(items, "i" + n, { reason: "visit_closed", requestId: "r1" });
  assert.equal(reasonWordOf(items[0]!), "visit_closed");
  items = markFailed(items, "i" + n, { reason: "something_new" });
  assert.equal(reasonWordOf(items[0]!), "unknown");
  items = markFailed(items, "i" + n, { reason: "malware_found" });
  assert.equal(reasonWordOf(items[0]!), "photo_unsafe");
});

test("an item behind a failed one is on hold and says it waits for an earlier item", () => {
  let items = add([], { kind: "answer", itemId: "a", answer: "met" });
  const first = items[0]!.id;
  items = add(items, { kind: "answer", itemId: "b", answer: "met" });
  items = markFailed(items, first, { reason: "invalid" });
  assert.equal(items[1]!.state, "blocked");
  assert.equal(reasonWordOf(items[1]!), "earlier_failed");
  assert.equal(groupOf(items[1]!), "attention");
  assert.equal(stateTone(items[1]!.state), "default");
});

test("a try that did not get through is waiting, not failed", () => {
  let items = add([], { kind: "note", text: "x" });
  items = markRetry(items, items[0]!.id, 1000, { reason: "network" });
  assert.equal(items[0]!.state, "queued");
  assert.equal(reasonWordOf(items[0]!), "waiting");
  assert.equal(groupOf(items[0]!), "waiting");
});

test("the list puts the items that need the person first and keeps order inside a group", () => {
  let items = add([], { kind: "answer", itemId: "a", answer: "met" });
  items = add(items, { kind: "answer", itemId: "b", answer: "met" });
  items = markFailed(items, items[0]!.id, { reason: "invalid" });
  assert.deepEqual(
    listGroup(items, "attention").map((i) => i.id),
    [items[0]!.id, items[1]!.id],
  );
  assert.deepEqual(listGroup(items, "waiting"), []);
});

test("a photo of an item that is still listed is not listed by itself", () => {
  let items = add([], { kind: "answer", itemId: "a", answer: "met" });
  const parent = items[0]!.id;
  items = add(
    items,
    {
      kind: "photo",
      purpose: "visit_photo",
      name: "g.jpg",
      type: "image/jpeg",
      size: 1,
      sha256: "ab",
    },
    { parentId: parent },
  );
  assert.deepEqual(
    listGroup(items, "waiting").map((i) => i.id),
    [parent],
  );
});
