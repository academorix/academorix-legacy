import assert from "node:assert/strict";
import { test } from "node:test";

import type { Delivery } from "@academorix/oversight-api";

import {
  canRetry,
  deliveryCounts,
  deliveryTone,
  hasQueued,
  isBounced,
  needsAttention,
  reasonKey,
} from "../deliveries.function.ts";

const d = (state: Delivery["state"]) => ({ state }) as Delivery;

test("a state's tone: sent is success, queued neutral, failed a warning, bounced a problem", () => {
  assert.equal(deliveryTone("sent"), "success");
  assert.equal(deliveryTone("queued"), "default");
  assert.equal(deliveryTone("failed"), "warning");
  assert.equal(deliveryTone("bounced"), "danger");
});

test("messages are counted by state", () => {
  assert.deepEqual(deliveryCounts([d("sent"), d("sent"), d("failed"), d("bounced"), d("queued")]), {
    queued: 1,
    sent: 2,
    failed: 1,
    bounced: 1,
  });
  assert.deepEqual(deliveryCounts([]), { queued: 0, sent: 0, failed: 0, bounced: 0 });
});

test("Retry is for a failed message, and only for an official who may export reports", () => {
  assert.equal(canRetry(d("failed"), true), true);
  assert.equal(canRetry(d("failed"), false), false);
  assert.equal(canRetry(d("bounced"), true), false);
  assert.equal(canRetry(d("queued"), true), false);
  assert.equal(canRetry(d("sent"), true), false);
  assert.equal(isBounced(d("bounced")), true);
  assert.equal(isBounced(d("failed")), false);
});

test("the list is read again while a message is queued, and not otherwise", () => {
  assert.equal(hasQueued(undefined), false);
  assert.equal(hasQueued([{ deliveries: [d("sent"), d("failed")] }]), false);
  assert.equal(hasQueued([{ deliveries: [d("sent")] }, { deliveries: [d("queued")] }]), true);
});

test("a run needs attention when a message failed or bounced", () => {
  assert.equal(needsAttention({ deliveries: [d("sent")] }), false);
  assert.equal(needsAttention({ deliveries: [d("sent"), d("failed")] }), true);
  assert.equal(needsAttention({ deliveries: [d("bounced")] }), true);
});

test("a reason the app has words for is named, any other is unknown", () => {
  assert.equal(reasonKey("mailbox_full"), "mailbox_full");
  assert.equal(reasonKey("provider_unavailable"), "provider_unavailable");
  assert.equal(reasonKey("something_new"), "unknown");
  assert.equal(reasonKey(undefined), "unknown");
});
